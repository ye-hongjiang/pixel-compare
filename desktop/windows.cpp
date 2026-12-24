#define NOMINMAX
#include <windows.h>
#include <shlwapi.h>
#include <shlobj.h>
#include <wincrypt.h>
#include <WebView2.h>
#include <functional>
#include <memory>
#include "host.hpp"

using std::wstring;
static HWND frame;
static ICoreWebView2Controller* controller;
static ICoreWebView2* view;
static bool ready=false;
static constexpr auto origin=L"https://pixel-compare.invalid/";
static constexpr UINT receive=WM_APP+1;
static constexpr UINT changed=WM_APP+2;

static wstring wide(const string& text) {
    int n=MultiByteToWideChar(CP_UTF8,0,text.data(),text.size(),nullptr,0);
    wstring result(n,0);
    MultiByteToWideChar(CP_UTF8,0,text.data(),text.size(),result.data(),n);
    return result;
}
static string utf8(const wstring& text) {
    int n=WideCharToMultiByte(CP_UTF8,0,text.data(),text.size(),nullptr,0,nullptr,nullptr);
    string result(n,0);
    WideCharToMultiByte(CP_UTF8,0,text.data(),text.size(),result.data(),n,nullptr,nullptr);
    return result;
}
static void check(HRESULT status) {
    if (FAILED(status)) {
        MessageBoxW(frame,L"Could not start WebView2. Install or repair the Microsoft Edge WebView2 Runtime.",
                    L"Pixel Compare",MB_ICONERROR);
        ExitProcess(1);
    }
}
template<class Interface,const IID& iid,class A,class B>
struct Callback final : Interface {
    LONG refs=1;
    std::function<void(A,B)> fn;
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out) override {
        *out=nullptr;
        if (id!=IID_IUnknown && id!=iid) return E_NOINTERFACE;
        *out=this; AddRef(); return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override {return InterlockedIncrement(&refs);}
    ULONG STDMETHODCALLTYPE Release() override {
        auto n=InterlockedDecrement(&refs);
        if (!n) delete this;
        return n;
    }
    HRESULT STDMETHODCALLTYPE Invoke(A a,B b) override { fn(a,b); return S_OK; }
};
template<class T,const IID& iid,class A,class B>
static auto callback(void (*fn)(A,B)) {
    auto p=new Callback<T,iid,A,B>();
    p->fn=fn;
    return std::shared_ptr<T>(p,[](T* v){v->Release();});
}
#define HANDLER(type,fn) callback<type,IID_##type>(fn).get()

struct Windows {
    Files files;
    std::map<int,std::pair<ULONG,wstring>> watches;
    void watch(const string& name,int id) {
        if (watches.size()>=2 || watches.count(id)) return;
        auto folder=ILCreateFromPathW(fs::u8path(name).parent_path().c_str());
        if (!folder) return;
        SHChangeNotifyEntry entry{folder,FALSE};
        auto token=SHChangeNotifyRegister(frame,SHCNRF_ShellLevel|SHCNRF_InterruptLevel|SHCNRF_NewDelivery,
            SHCNE_UPDATEITEM|SHCNE_CREATE|SHCNE_DELETE|SHCNE_RENAMEITEM,changed,1,&entry);
        ILFree(folder);
        if (token) watches.emplace(id,std::make_pair(token,wide(name)));
    }
    void unwatch(int id) {
        auto it=watches.find(id);
        if (it==watches.end()) return;
        SHChangeNotifyDeregister(it->second.first);
        watches.erase(it);
    }
    void notify(WPARAM w,LPARAM l) {
        PIDLIST_ABSOLUTE* items=nullptr;
        LONG event=0;
        auto lock=SHChangeNotification_Lock(reinterpret_cast<HANDLE>(w),l,&items,&event);
        if (!lock) return;
        wchar_t path[MAX_PATH];
        std::set<int> keys;
        for (int i=0;i<2;++i) {
            if (!items[i] || !SHGetPathFromIDListW(items[i],path)) continue;
            for (auto& [id,watch]:watches)
                if (!_wcsicmp(path,watch.second.c_str())) keys.insert(id);
        }
        SHChangeNotification_Unlock(lock);
        for (int key:keys) send({"change",key});
    }
    static Paths dialog(bool save) {
        std::vector<wchar_t> names(65536);
        if (save) wcscpy(names.data(),L"difference.png");
        OPENFILENAMEW d{sizeof(d)};
        d.hwndOwner=frame;
        d.lpstrFilter=save?L"PNG image\0*.png\0":L"Pictures\0*.png;*.jpg;*.jpeg;*.bmp\0All files\0*.*\0";
        d.lpstrFile=names.data(); d.nMaxFile=names.size();
        d.lpstrDefExt=save?L"png":nullptr;
        d.Flags=OFN_EXPLORER|OFN_NOCHANGEDIR|OFN_PATHMUSTEXIST|
            (save?OFN_OVERWRITEPROMPT:OFN_FILEMUSTEXIST|OFN_ALLOWMULTISELECT);
        if (!(save?GetSaveFileNameW(&d):GetOpenFileNameW(&d))) return {};
        fs::path first(names.data());
        auto next=names.data()+wcslen(names.data())+1;
        if (save || !*next) return {first.u8string()};
        Paths selected;
        for (;*next;next+=wcslen(next)+1) selected.push_back((first/next).u8string());
        return selected;
    }
    Paths choose(){return dialog(false);}
    fs::path destination(){
        auto paths=dialog(true);
        return paths.empty()?fs::path{}:fs::u8path(paths.front());
    }
    string encode(const string& bytes) {
        DWORD size=0,flags=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF;
        auto p=reinterpret_cast<const BYTE*>(bytes.data());
        CryptBinaryToStringA(p,bytes.size(),flags,nullptr,&size);
        string out(size,0);
        if (!CryptBinaryToStringA(p,bytes.size(),flags,out.data(),&size)) throw std::runtime_error("Encoding failed.");
        out.resize(size);
        return out;
    }
    string decode(const string& data) {
        DWORD size=data.size();
        string out(size,0);
        if (!CryptStringToBinaryA(data.data(),data.size(),CRYPT_STRING_BASE64,
                reinterpret_cast<BYTE*>(out.data()),&size,nullptr,nullptr)) throw std::runtime_error("Invalid PNG.");
        out.resize(size);
        return out;
    }
    void control(const string& op,const json& args){
        if (op=="icon") {
            auto png=decode(args.at(2).get<string>());
            auto icon=CreateIconFromResourceEx(reinterpret_cast<BYTE*>(png.data()),png.size(),
                                               TRUE,0x30000,0,0,LR_DEFAULTCOLOR);
            if (icon) {
                auto old=SendMessageW(frame,WM_SETICON,ICON_SMALL,reinterpret_cast<LPARAM>(icon));
                if (old) DestroyIcon(reinterpret_cast<HICON>(old));
            }
        }
        if (op=="ready") {
            ready=true;
            KillTimer(frame,2);
            ShowWindow(frame,SW_SHOW);
            // The controller was created while its parent was hidden. Showing the
            // HWND alone can leave the loaded page and its child windows hidden.
            check(controller->put_IsVisible(TRUE));
            controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        }
    }
    void quit(){DestroyWindow(frame);}
    void send(const json& data){view->PostWebMessageAsJson(wide(data.dump(-1,' ',false,json::error_handler_t::replace)).c_str());}
};
static Windows* host;

struct FileDrop final : IDropTarget {
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out) override {
        *out=nullptr;
        if (id!=IID_IUnknown && id!=IID_IDropTarget) return E_NOINTERFACE;
        *out=this; return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override {return 2;}
    ULONG STDMETHODCALLTYPE Release() override {return 1;}
    HRESULT STDMETHODCALLTYPE DragEnter(IDataObject*,DWORD,POINTL,DWORD* effect) override {*effect&=DROPEFFECT_COPY;return S_OK;}
    HRESULT STDMETHODCALLTYPE DragOver(DWORD,POINTL,DWORD* effect) override {*effect&=DROPEFFECT_COPY;return S_OK;}
    HRESULT STDMETHODCALLTYPE DragLeave() override {return S_OK;}
    HRESULT STDMETHODCALLTYPE Drop(IDataObject* obj,DWORD,POINTL pos,DWORD* effect) override {
        FORMATETC format{CF_HDROP,nullptr,DVASPECT_CONTENT,-1,TYMED_HGLOBAL};
        STGMEDIUM data{};
        *effect=DROPEFFECT_NONE;
        if (ready && SUCCEEDED(obj->GetData(&format,&data))) {
            auto h=static_cast<HDROP>(data.hGlobal);
            Paths paths;
            wchar_t path[32768];
            for (UINT i=0;i<3 && DragQueryFileW(h,i,path,32768);++i) paths.push_back(utf8(path));
            ReleaseStgMedium(&data);
            POINT p{pos.x,pos.y};
            ScreenToClient(frame,&p);
            double factor=96.0/GetDpiForWindow(frame);
            host->send({"drop",{host->files.selected(paths),p.x*factor,p.y*factor}});
            *effect=DROPEFFECT_COPY;
        }
        return S_OK;
    }
};
static FileDrop drop;

static void resize() {
    RECT rect;
    GetClientRect(frame,&rect);
    if (controller) controller->put_Bounds(rect);
}
static void message(ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs* args) {
    LPWSTR source=nullptr,value=nullptr;
    if (SUCCEEDED(args->get_Source(&source)) && !wcscmp(source,origin) &&
        SUCCEEDED(args->TryGetWebMessageAsString(&value))) {
        // A native modal dialog must run outside the WebView2 callback.
        PostMessageW(frame,receive,0,reinterpret_cast<LPARAM>(new string(utf8(value))));
    }
    CoTaskMemFree(source); CoTaskMemFree(value);
}
static void navigate(ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* args) {
    LPWSTR url=nullptr;
    static bool loaded=false;
    if (loaded || FAILED(args->get_Uri(&url)) || wcscmp(url,origin)) args->put_Cancel(TRUE);
    else loaded=true;
    CoTaskMemFree(url);
}
static void popup(ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* args){args->put_Handled(TRUE);}
static ICoreWebView2Environment* environment;
static void resource(ICoreWebView2*,ICoreWebView2WebResourceRequestedEventArgs* args) {
    ICoreWebView2WebResourceRequest* request=nullptr;
    LPWSTR url=nullptr;
    check(args->get_Request(&request));
    check(request->get_Uri(&url));
    bool local=!wcscmp(url,origin);
    request->Release(); CoTaskMemFree(url);
    IStream* stream=nullptr;
    if (local) {
        wchar_t exe[32768];
        GetModuleFileNameW(nullptr,exe,32768);
        auto page=fs::path(exe).parent_path()/L"PixelCompare.html";
        check(SHCreateStreamOnFileEx(page.c_str(),STGM_READ|STGM_SHARE_DENY_WRITE,0,FALSE,nullptr,&stream));
    }
    ICoreWebView2WebResourceResponse* response=nullptr;
    check(environment->CreateWebResourceResponse(stream,local?200:403,local?L"OK":L"Blocked",
        L"Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store",&response));
    args->put_Response(response);
    response->Release();
    if (stream) stream->Release();
}
static void created(HRESULT status,ICoreWebView2Controller* ctl) {
    check(status);
    controller=ctl; ctl->AddRef();
    check(ctl->get_CoreWebView2(&view));
    ICoreWebView2Controller4* ctl4=nullptr;
    check(ctl->QueryInterface(IID_ICoreWebView2Controller4,reinterpret_cast<void**>(&ctl4)));
    check(ctl4->put_AllowExternalDrop(FALSE)); ctl4->Release();
    ICoreWebView2Settings* settings=nullptr;
    check(view->get_Settings(&settings));
    settings->put_AreDefaultContextMenusEnabled(FALSE);
    settings->put_AreDevToolsEnabled(FALSE);
    settings->put_IsStatusBarEnabled(FALSE);
    settings->put_IsZoomControlEnabled(FALSE);
    settings->put_AreHostObjectsAllowed(FALSE);
    settings->Release();
    EventRegistrationToken token{};
    check(view->add_NavigationStarting(HANDLER(ICoreWebView2NavigationStartingEventHandler,navigate),&token));
    check(view->add_NewWindowRequested(HANDLER(ICoreWebView2NewWindowRequestedEventHandler,popup),&token));
    check(view->add_WebMessageReceived(HANDLER(ICoreWebView2WebMessageReceivedEventHandler,message),&token));
    check(view->AddWebResourceRequestedFilter(L"https://*",COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL));
    check(view->AddWebResourceRequestedFilter(L"http://*",COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL));
    check(view->add_WebResourceRequested(HANDLER(ICoreWebView2WebResourceRequestedEventHandler,resource),&token));
    resize();
    check(view->Navigate(origin));
}
static void initialized(HRESULT status,ICoreWebView2Environment* env) {
    check(status);
    environment=env; env->AddRef();
    check(env->CreateCoreWebView2Controller(frame,HANDLER(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,created)));
}
static LRESULT CALLBACK process(HWND hwnd,UINT msg,WPARAM w,LPARAM l) {
    switch (msg) {
        case WM_SIZE:
            if (ready) controller->put_IsVisible(w!=SIZE_MINIMIZED);
            if (frame && w!=SIZE_MINIMIZED) resize();
            return 0;
        case WM_SETFOCUS: if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC); return 0;
        case WM_GETMINMAXINFO: reinterpret_cast<MINMAXINFO*>(l)->ptMinTrackSize={600,480}; return 0;
        case WM_DPICHANGED: {
            auto r=reinterpret_cast<RECT*>(l);
            SetWindowPos(hwnd,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER);
            return 0;
        }
        case changed: host->notify(w,l);return 0;
        case receive: {
            std::unique_ptr<string> data(reinterpret_cast<string*>(l));
            dispatch(*host,*data);return 0;
        }
        case WM_CLOSE:
            if (ready) {host->send({"closing",nullptr});SetTimer(hwnd,1,2500,nullptr);}
            else DestroyWindow(hwnd);
            return 0;
        case WM_TIMER:
            if (w==1) DestroyWindow(hwnd);
            if (w==2 && !ready) check(E_FAIL);
            return 0;
        case WM_DESTROY:
            while (!host->watches.empty()) host->unwatch(host->watches.begin()->first);
            RevokeDragDrop(hwnd);
            if (controller) controller->Close();
            PostQuitMessage(0);return 0;
    }
    return DefWindowProcW(hwnd,msg,w,l);
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    check(OleInitialize(nullptr));
    auto config=fs::path(_wgetenv(L"APPDATA"))/L"Pixel Compare";
    Windows ui{Files(config)}; host=&ui;
    auto name=L"PixelCompareWebView";
    if (auto existing=FindWindowW(name,nullptr)) {
        if (IsIconic(existing)) ShowWindow(existing,SW_RESTORE);
        SetForegroundWindow(existing);return 0;
    }
    WNDCLASSW wc{};
    wc.hInstance=instance;wc.lpfnWndProc=process;wc.lpszClassName=name;
    wc.hCursor=LoadCursor(nullptr,IDC_ARROW);
    wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(1));
    RegisterClassW(&wc);
    frame=CreateWindowW(name,L"Pixel Compare",WS_OVERLAPPEDWINDOW,CW_USEDEFAULT,CW_USEDEFAULT,
        std::min(1440,GetSystemMetrics(SM_CXSCREEN)),std::min(980,GetSystemMetrics(SM_CYSCREEN)),nullptr,nullptr,instance,nullptr);
    check(RegisterDragDrop(frame,&drop));
    SetTimer(frame,2,30000,nullptr);
    check(CreateCoreWebView2EnvironmentWithOptions(nullptr,(config/L"WebView2").c_str(),nullptr,
        HANDLER(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,initialized)));
    MSG msg;
    while (GetMessageW(&msg,nullptr,0,0)>0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
    OleUninitialize();
    return 0;
}
