#include <algorithm>
#include <cmath>
#include <dlfcn.h>
#include <gtk/gtk.h>
#include <webkit2/webkit2.h>
#include "host.hpp"

// The APIs used below have the same ABI in WebKitGTK 4.0 and 4.1.
// Resolve one library and its matching JavaScriptCore, never load both libsoup versions.
static void* library;
#define API(name) static decltype(&name) name##_fn
API(webkit_web_context_new_ephemeral);
API(webkit_web_context_set_sandbox_enabled);
API(webkit_web_view_new_with_context);
API(webkit_web_view_get_user_content_manager);
API(webkit_user_content_manager_register_script_message_handler);
API(webkit_javascript_result_get_js_value);
API(jsc_value_to_string);
API(webkit_web_view_run_javascript);
API(webkit_web_view_load_html);
API(webkit_policy_decision_ignore);
API(webkit_web_view_get_uri);
#undef API

static bool loadWebKit() {
    library=dlopen("libwebkit2gtk-4.1.so.0",RTLD_NOW|RTLD_LOCAL);
    if (!library) library=dlopen("libwebkit2gtk-4.0.so.37",RTLD_NOW|RTLD_LOCAL);
    if (!library) return false;
#define API(name) if (!(name##_fn=reinterpret_cast<decltype(&name)>(dlsym(library,#name)))) return false
    API(webkit_web_context_new_ephemeral);
    API(webkit_web_context_set_sandbox_enabled);
    API(webkit_web_view_new_with_context);
    API(webkit_web_view_get_user_content_manager);
    API(webkit_user_content_manager_register_script_message_handler);
    API(webkit_javascript_result_get_js_value);
    API(jsc_value_to_string);
    API(webkit_web_view_run_javascript);
    API(webkit_web_view_load_html);
    API(webkit_policy_decision_ignore);
    API(webkit_web_view_get_uri);
#undef API
    return true;
}

static string take(char* text) {
    string result=text?text:"";
    g_free(text);
    return result;
}
static string clipboard;
struct Linux {
    Files files{fs::path(g_get_user_config_dir())/"Pixel Compare"};
    GtkWindow* window=nullptr;
    WebKitWebView* web=nullptr;
    bool ready=false;
    gint64 pasteDeadline=0;
    bool loading=true;
    bool titlePressed=false;
    int titleX=0, titleY=0;
    std::map<int,GFileMonitor*> watches;
    void watch(const string& name,int id);
    void unwatch(int id) {
        auto it=watches.find(id);
        if (it==watches.end()) return;
        g_file_monitor_cancel(it->second);
        g_object_unref(it->second);
        watches.erase(it);
    }
    void send(const json& data) {
        auto code="window.pixelReply("+data.dump(-1,' ',true,json::error_handler_t::replace)+")";
        webkit_web_view_run_javascript_fn(web,code.c_str(),nullptr,nullptr,nullptr);
    }
    Paths dialog(bool save) {
        auto widget=gtk_file_chooser_dialog_new(save?"Save PNG":"Open Images",window,
            save?GTK_FILE_CHOOSER_ACTION_SAVE:GTK_FILE_CHOOSER_ACTION_OPEN,
            "Cancel",GTK_RESPONSE_CANCEL,save?"Save":"Open",GTK_RESPONSE_ACCEPT,nullptr);
        auto chooser=GTK_FILE_CHOOSER(widget);
        if (save) {
            gtk_file_chooser_set_current_name(chooser,"difference.png");
            gtk_file_chooser_set_do_overwrite_confirmation(chooser,TRUE);
        } else gtk_file_chooser_set_select_multiple(chooser,TRUE);
        Paths paths;
        if (gtk_dialog_run(GTK_DIALOG(widget))==GTK_RESPONSE_ACCEPT) {
            auto names=gtk_file_chooser_get_filenames(chooser);
            for (auto i=names;i;i=i->next) paths.emplace_back(static_cast<char*>(i->data));
            g_slist_free_full(names,g_free);
        }
        gtk_widget_destroy(widget);
        return paths;
    }
    Paths choose(){return dialog(false);}
    fs::path destination(){
        auto paths=dialog(true);
        return paths.empty()?fs::path{}:fs::u8path(paths.front());
    }
    string encode(const string& bytes) {
        return take(g_base64_encode(reinterpret_cast<const guchar*>(bytes.data()),bytes.size()));
    }
    string decode(const string& data) {
        gsize size;
        auto p=g_base64_decode(data.c_str(),&size);
        string result(reinterpret_cast<char*>(p),size);
        g_free(p);
        return result;
    }
    void toggle() {
        if (gtk_window_is_maximized(window)) gtk_window_unmaximize(window);
        else gtk_window_maximize(window);
    }
    void quit(){gtk_widget_destroy(GTK_WIDGET(window));}
    void paste(int id);
    void control(const string& op,const json& args) {
        auto cb=gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
        if (op=="text") gtk_clipboard_set_text(cb,args.at(2).get<string>().c_str(),-1);
        if (op=="copy") {
            auto bytes=decode(args.at(2).get<string>());
            GtkTargetEntry target{const_cast<char*>("image/png"),0,0};
            gtk_clipboard_set_with_data(cb,&target,1,[](GtkClipboard*,GtkSelectionData* out,guint,gpointer){
                gtk_selection_data_set(out,gdk_atom_intern_static_string("image/png"),8,
                    reinterpret_cast<const guchar*>(clipboard.data()),clipboard.size());
            },[](GtkClipboard*,gpointer){clipboard.clear();},nullptr);
            clipboard=std::move(bytes);
            gtk_clipboard_set_can_store(cb,&target,1);
        }
        if (op=="ready") {
            ready=true;
            send({"maximize",bool(gtk_window_is_maximized(window))});
            gtk_widget_grab_focus(GTK_WIDGET(web));
        }
        if (op=="maximize") toggle();
        if (op=="minimize") gtk_window_iconify(window);
        if (op=="close") gtk_window_close(window);
    }
};
static Linux host;
// WebKitGTK can deliver a trusted paste event with an empty DataTransfer.
// Only a native Ctrl+V authorizes one image request. Never read clipboard paths.
static gboolean keyPress(GtkWidget*,GdkEventKey* event,gpointer) {
    auto mods=event->state & gtk_accelerator_get_default_mod_mask();
    bool paste=mods==GDK_CONTROL_MASK && gdk_keyval_to_lower(event->keyval)==GDK_KEY_v;
    host.pasteDeadline=paste ? g_get_monotonic_time()+2*G_TIME_SPAN_SECOND : 0;
    return FALSE;
}
void Linux::paste(int id) {
    auto deadline=pasteDeadline;
    pasteDeadline=0;
    if (g_get_monotonic_time()>deadline || !gtk_window_is_active(window))
        throw std::runtime_error("Press Ctrl+V to paste an image.");
    auto cb=gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
    gtk_clipboard_request_targets(cb,[](GtkClipboard* cb,GdkAtom* targets,gint count,gpointer key){
        for (auto mime:{"image/png","image/jpeg","image/bmp"}) {
            auto target=gdk_atom_intern_static_string(mime);
            if (count<=0 || std::find(targets,targets+count,target)==targets+count) continue;
            gtk_clipboard_request_contents(cb,target,[](GtkClipboard*,GtkSelectionData* data,gpointer key){
                int size=gtk_selection_data_get_length(data);
                int id=GPOINTER_TO_INT(key);
                if (size>256*1024*1024) host.send({id,nullptr,"Clipboard image exceeds 256 MiB."});
                else if (size>0) host.send({id,take(g_base64_encode(gtk_selection_data_get_data(data),size))});
                else host.send({id,nullptr});
            },key);
            return;
        }
        host.send({GPOINTER_TO_INT(key),nullptr});
    },GINT_TO_POINTER(id));
}
void Linux::watch(const string& name,int id) {
    if (watches.size()>=2 || watches.count(id)) return;
    auto file=g_file_new_for_path(name.c_str());
    auto monitor=g_file_monitor_file(file,G_FILE_MONITOR_WATCH_MOVES,nullptr,nullptr);
    g_object_unref(file);
    if (!monitor) return;
    watches[id]=monitor;
    g_signal_connect(monitor,"changed",G_CALLBACK(+[](GFileMonitor*,GFile*,GFile*,GFileMonitorEvent,gpointer key){
        host.send({"change",GPOINTER_TO_INT(key)});
    }),GINT_TO_POINTER(id));
}
static void message(WebKitUserContentManager*,WebKitJavascriptResult* result,gpointer) {
    auto uri=webkit_web_view_get_uri_fn(host.web);
    if (!uri || strcmp(uri,"about:blank")) return;
    auto value=webkit_javascript_result_get_js_value_fn(result);
    dispatch(host,take(jsc_value_to_string_fn(value)));
}
static gboolean policy(WebKitWebView*,WebKitPolicyDecision* decision,WebKitPolicyDecisionType type,gpointer) {
    if (type==WEBKIT_POLICY_DECISION_TYPE_RESPONSE) return FALSE;
    if (host.loading && type==WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION) {
        host.loading=false;
        return FALSE;
    }
    webkit_policy_decision_ignore_fn(decision);
    return TRUE;
}
static gboolean press(GtkWidget* widget,GdkEventButton* event,gpointer) {
    if (event->button!=1) return FALSE;
    host.titlePressed=false;
    auto w=gtk_widget_get_allocated_width(widget);
    auto h=gtk_widget_get_allocated_height(widget);
    if (event->x>=w-138 || event->y>=(h<=720?30:34)) return FALSE;
    if (event->type==GDK_2BUTTON_PRESS) host.toggle();
    else if (!gtk_window_is_maximized(host.window))
        gtk_window_begin_move_drag(host.window,1,event->x_root,event->y_root,event->time);
    else if (event->type==GDK_BUTTON_PRESS) {
        // Starting a move on a maximized window can overwrite its restore size on double-click.
        host.titlePressed=true;
        host.titleX=event->x_root;
        host.titleY=event->y_root;
    }
    return TRUE;
}
static gboolean motion(GtkWidget* widget,GdkEventMotion* event,gpointer) {
    if (!host.titlePressed || !(event->state&GDK_BUTTON1_MASK)) return FALSE;
    if (gtk_drag_check_threshold(widget,host.titleX,host.titleY,event->x_root,event->y_root)) {
        host.titlePressed=false;
        gtk_window_begin_move_drag(host.window,1,host.titleX,host.titleY,event->time);
    }
    return TRUE;
}
static gboolean release(GtkWidget*,GdkEventButton* event,gpointer) {
    if (event->button!=1 || !host.titlePressed) return FALSE;
    host.titlePressed=false;
    return TRUE;
}
static GdkAtom uriList() {
    return gdk_atom_intern_static_string("text/uri-list");
}
static gboolean dragMotion(GtkWidget*,GdkDragContext* context,gint,gint,guint time,gpointer) {
    if (!g_list_find(gdk_drag_context_list_targets(context),uriList())) return FALSE;
    // WebKit otherwise requests the URI list during hover, before GTK has drop coordinates.
    auto action=(gdk_drag_context_get_actions(context)&GDK_ACTION_COPY) ? GDK_ACTION_COPY : GdkDragAction(0);
    gdk_drag_status(context,action,time);
    return TRUE;
}
static gboolean drop(GtkWidget* widget,GdkDragContext* context,gint,gint,guint time,gpointer) {
    if (!g_list_find(gdk_drag_context_list_targets(context),uriList())) return FALSE;
    g_object_set_data(G_OBJECT(context),"pixel-file-drop",GINT_TO_POINTER(1));
    gtk_drag_get_data(widget,context,uriList(),time);
    return TRUE;
}
static void receive(GtkWidget* widget,GdkDragContext* context,gint x,gint y,
                    GtkSelectionData* data,guint,guint time,gpointer) {
    if (gtk_selection_data_get_target(data)!=uriList()) return;
    g_signal_stop_emission_by_name(widget,"drag-data-received");
    if (!g_object_steal_data(G_OBJECT(context),"pixel-file-drop")) return;
    Paths paths;
    auto uris=gtk_selection_data_get_uris(data);
    if (uris) {
        for (auto i=uris;*i && paths.size()<3;++i) {
            auto file=g_file_new_for_uri(*i);
            auto path=take(g_file_get_path(file));
            if (!path.empty() && g_utf8_validate(path.c_str(),-1,nullptr)) paths.push_back(path);
            g_object_unref(file);
        }
        g_strfreev(uris);
    }
    gtk_drag_finish(context,!paths.empty(),FALSE,time);
    if (!paths.empty()) host.send({"drop",{host.files.selected(paths),x,y}});
}
static gboolean closing(GtkWidget*,GdkEvent*,gpointer) {
    if (!host.ready) return FALSE;
    host.send({"closing",nullptr});
    g_timeout_add(2500,[](gpointer)->gboolean{host.quit();return G_SOURCE_REMOVE;},nullptr);
    return TRUE;
}
static gboolean state(GtkWidget*,GdkEventWindowState* event,gpointer) {
    if (host.ready) host.send({"maximize",bool(event->new_window_state&GDK_WINDOW_STATE_MAXIMIZED)});
    return FALSE;
}
static constexpr int cornerRadius=6;
static gboolean roundTitle(GtkWidget*,cairo_t* cr,gpointer) {
    if (gtk_window_is_maximized(host.window)) return FALSE;
    // Clip the painted WebView, including the close button, but leave the GTK shadow intact.
    GtkAllocation page;
    gtk_widget_get_allocation(GTK_WIDGET(host.web),&page);
    for (int side : {0,1}) {
        cairo_save(cr);
        cairo_set_antialias(cr,CAIRO_ANTIALIAS_BEST);
        cairo_set_operator(cr,CAIRO_OPERATOR_CLEAR);
        cairo_translate(cr,page.x+side*page.width,page.y);
        if (side) cairo_scale(cr,-1,1);
        cairo_move_to(cr,0,0);
        cairo_arc_negative(cr,cornerRadius,cornerRadius,cornerRadius,-G_PI_2,-G_PI);
        cairo_close_path(cr);
        cairo_fill(cr);
        cairo_restore(cr);
    }
    return FALSE;
}
static void shapeFrame(GtkWidget* win,GtkAllocation* area,gpointer) {
    // Without a compositor, the X11 window itself must exclude the corner pixels.
    if (gtk_window_is_maximized(GTK_WINDOW(win))) {
        gtk_widget_shape_combine_region(win,nullptr);
        return;
    }
    cairo_rectangle_int_t bounds{0,0,area->width,area->height};
    auto region=cairo_region_create_rectangle(&bounds);
    // Sample the circle at each row's pixel centers in GTK logical coordinates.
    for (int y=0;y<cornerRadius;++y) {
        double dy=cornerRadius-y-0.5;
        int cut=std::lround(cornerRadius-std::sqrt(cornerRadius*cornerRadius-dy*dy));
        if (!cut) break;
        cairo_rectangle_int_t strip{0,y,cut,1};
        cairo_region_subtract_rectangle(region,&strip);
        strip.x=area->width-cut;
        cairo_region_subtract_rectangle(region,&strip);
    }
    gtk_widget_shape_combine_region(win,region);
    cairo_region_destroy(region);
}
static void setupCorners(GtkWidget* win) {
    if (gtk_style_context_has_class(gtk_widget_get_style_context(win),"solid-csd")) {
        g_signal_connect(win,"size-allocate",G_CALLBACK(shapeFrame),nullptr);
        return;
    }
    auto provider=gtk_css_provider_new();
    auto radius=std::to_string(cornerRadius)+"px";
    auto css="window.csd, window.csd decoration {border-radius:"+radius+" "+radius+" 0 0;}"
             "window.csd.maximized, window.csd.maximized decoration {border-radius:0;}";
    gtk_css_provider_load_from_data(provider,css.c_str(),-1,nullptr);
    gtk_style_context_add_provider(gtk_widget_get_style_context(win),GTK_STYLE_PROVIDER(provider),
                                   GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
    g_object_unref(provider);
    g_signal_connect_after(win,"draw",G_CALLBACK(roundTitle),nullptr);
}
static void activate(GtkApplication* app,gpointer) {
    if (host.window) {gtk_window_present(host.window);return;}
    auto dir=fs::canonical("/proc/self/exe").parent_path();
    auto win=gtk_application_window_new(app);
    host.window=GTK_WINDOW(win);
    gtk_window_set_title(host.window,"Pixel Compare");
    gtk_window_set_default_size(host.window,1440,980);
    gtk_widget_set_size_request(win,600,480);
    gtk_window_set_icon_from_file(host.window,(dir/"pixel-compare.png").c_str(),nullptr);
    std::ifstream page(dir/"PixelCompare.html");
    string html(std::istreambuf_iterator<char>{page},{});
    if (html.empty() || !loadWebKit()) {
        auto dialog=gtk_message_dialog_new(host.window,GTK_DIALOG_MODAL,GTK_MESSAGE_ERROR,GTK_BUTTONS_CLOSE,
            "Pixel Compare needs its application files and WebKitGTK 4.1 or 4.0 (2.38 or newer).");
        gtk_dialog_run(GTK_DIALOG(dialog));gtk_widget_destroy(dialog);host.quit();return;
    }
    // Keep GTK's client-side resize handles while WebKit draws the only visible title bar.
    auto titlebar=gtk_box_new(GTK_ORIENTATION_HORIZONTAL,0);
    gtk_widget_set_no_show_all(titlebar,TRUE);
    gtk_window_set_titlebar(host.window,titlebar);
    auto context=webkit_web_context_new_ephemeral_fn();
    webkit_web_context_set_sandbox_enabled_fn(context,TRUE);
    auto widget=webkit_web_view_new_with_context_fn(context);
    host.web=reinterpret_cast<WebKitWebView*>(widget);
    g_object_unref(context);
    auto manager=webkit_web_view_get_user_content_manager_fn(host.web);
    g_signal_connect(manager,"script-message-received::pixel",G_CALLBACK(message),nullptr);
    webkit_user_content_manager_register_script_message_handler_fn(manager,"pixel");
    g_signal_connect(widget,"decide-policy",G_CALLBACK(policy),nullptr);
    g_signal_connect(widget,"key-press-event",G_CALLBACK(keyPress),nullptr);
    g_signal_connect(widget,"button-press-event",G_CALLBACK(press),nullptr);
    g_signal_connect(widget,"motion-notify-event",G_CALLBACK(motion),nullptr);
    g_signal_connect(widget,"button-release-event",G_CALLBACK(release),nullptr);
    g_signal_connect(widget,"drag-motion",G_CALLBACK(dragMotion),nullptr);
    g_signal_connect(widget,"drag-drop",G_CALLBACK(drop),nullptr);
    g_signal_connect(widget,"drag-data-received",G_CALLBACK(receive),nullptr);
    g_signal_connect(win,"window-state-event",G_CALLBACK(state),nullptr);
    g_signal_connect(win,"delete-event",G_CALLBACK(closing),nullptr);
    gtk_container_add(GTK_CONTAINER(win),widget);
    setupCorners(win);
    gtk_widget_show_all(win);
    webkit_web_view_load_html_fn(host.web,html.c_str(),"about:blank");
}
int main() {
    umask(0077);
    auto app=gtk_application_new("org.pixelcompare.Desktop",G_APPLICATION_FLAGS_NONE);
    g_signal_connect(app,"activate",G_CALLBACK(activate),nullptr);
    int status=g_application_run(G_APPLICATION(app),0,nullptr);
    g_object_unref(app);
    return status;
}
