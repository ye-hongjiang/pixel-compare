#pragma once
#include <filesystem>
#include <fstream>
#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>
#include <nlohmann/json.hpp>
#ifdef _WIN32
#include <windows.h>
#else
#include <sys/stat.h>
#endif

namespace fs = std::filesystem;
using json = nlohmann::json;
using std::string;
using Paths = std::vector<string>;

// Paths enter this set only through a native picker, a native drop or the initial history.
class Files {
    fs::path history;
    std::set<string> known;

    void validate(const string& data, bool loading) {
        auto records = json::parse(data);
        std::set<string> found;
        for (auto group : {"saved", "recent"}) {
            auto& list = records.at(group);
            if (!list.is_array()) throw std::runtime_error("Invalid history.");
            for (auto& record : list) {
                auto& refs = record.at("refs");
                if (!refs.is_array() || refs.size()!=2) throw std::runtime_error("Invalid image pair.");
                for (auto& ref : refs) {
                    if (ref.find("path")==ref.end()) continue;
                    auto name = ref.at("path").get<string>();
                    if (!local(name) || (!loading && !known.count(name)))
                        throw std::runtime_error("Unknown image path.");
                    found.insert(name);
                }
            }
        }
        if (loading) known.insert(found.begin(),found.end());
    }

    static bool local(const string& name) {
        return name.find('\0')==string::npos && fs::u8path(name).is_absolute();
    }
public:
    explicit Files(fs::path config):history(config/"sessions.json") {}
    json load() {
        try {
            if (!fs::exists(history)) return nullptr;
            std::ifstream in(history,std::ios::binary);
            string data(std::istreambuf_iterator<char>{in},{});
            validate(data,true);
            return data;
        } catch (...) { return "invalid"; }
    }
    void save(const string& data) {
        validate(data,false);
        fs::create_directories(history.parent_path());
        auto tmp=history;
        tmp+=".tmp";
        std::ofstream out;
        out.exceptions(std::ios::badbit|std::ios::failbit);
        out.open(tmp,std::ios::binary);
        out<<data;
        out.close();
        fs::rename(tmp,history);
    }
    Paths selected(Paths paths) {
        if (paths.size()<=2) {
            for (auto& name:paths) {
                if (!local(name)) throw std::runtime_error("Expected a local file.");
                known.insert(name);
            }
        }
        return paths;
    }
    json stat(const string& name) const {
        if (!known.count(name)) throw std::runtime_error("Please select this image again.");
        auto path=fs::u8path(name);
        if (!fs::is_regular_file(path) || fs::file_size(path)>256*1024*1024)
            throw std::runtime_error("Expected an image file up to 256 MiB.");
#ifdef _WIN32
        WIN32_FILE_ATTRIBUTE_DATA info;
        if (!GetFileAttributesExW(path.c_str(),GetFileExInfoStandard,&info))
            throw std::runtime_error("Cannot read file information.");
        auto t=info.ftLastWriteTime;
        auto ms=((int64_t(t.dwHighDateTime)<<32)+t.dwLowDateTime-116444736000000000LL)/10000.0;
#else
        struct ::stat s{};
        if (::stat(path.c_str(),&s)) throw std::runtime_error("Cannot read file information.");
        auto ms=s.st_mtim.tv_sec*1000.0+s.st_mtim.tv_nsec/1e6;
#endif
        return {{"name",path.filename().u8string()},{"size",fs::file_size(path)},{"lastModified",ms}};
    }
    string read(const json& args) const {
        auto name=args.at(2).get<string>();
        auto size=args.at(4).get<size_t>(), offset=args.at(5).get<size_t>();
        auto verify=[&]{
            auto info=stat(name);
            if (info["size"]!=size || info["lastModified"]!=args.at(3) || offset>=size)
                throw std::runtime_error("Image is still being written.");
        };
        verify();
        string bytes(std::min<size_t>(size-offset,3*1024*1024),'\0');
        std::ifstream input(fs::u8path(name),std::ios::binary);
        if (!input.seekg(offset).read(bytes.data(),bytes.size()))
            throw std::runtime_error("Cannot read the selected image.");
        verify();
        return bytes;
    }
    void exportPng(const fs::path& path, const string& png) const {
        if (png.compare(0,8,"\x89PNG\r\n\x1a\n")!=0) throw std::runtime_error("Invalid PNG.");
        if (fs::exists(path)) {
            if (!fs::is_regular_file(path) || fs::equivalent(path,history))
                throw std::runtime_error("Choose another file.");
            for (const auto& name:known) {
                std::error_code error;
                if (fs::equivalent(path,fs::u8path(name),error))
                    throw std::runtime_error("Choose a different file from the source image.");
            }
        }
        std::ofstream out(path,std::ios::binary);
        out.write(png.data(),png.size());
        out.close();
        if (!out) throw std::runtime_error("Could not save the PNG.");
    }
};

// Both WebViews send the same fixed set of operations. No generic filesystem or shell API.
template<class UI>
void dispatch(UI& ui, const string& message) {
    int id=0;
    try {
        auto args=json::parse(message);
        id=args.at(0).get<int>();
        auto op=args.at(1).get<string>();
        json result=nullptr;
        if (op=="history") result=ui.files.load();
        else if (op=="save") ui.files.save(args.at(2).get<string>());
        else if (op=="pick") result=ui.files.selected(ui.choose());
        else if (op=="stat") result=ui.files.stat(args.at(2).get<string>());
        else if (op=="watch") {
            auto name=args.at(2).get<string>();
            ui.files.stat(name);
            ui.watch(name,args.at(3).get<int>());
        }
        else if (op=="unwatch") ui.unwatch(args.at(2).get<int>());
        else if (op=="read") result=ui.encode(ui.files.read(args));
#ifndef _WIN32
        else if (op=="paste") { ui.paste(id); return; }
#endif
        else if (op=="export") {
            auto path=ui.destination();
            if (!path.empty()) ui.files.exportPng(path,ui.decode(args.at(2).get<string>()));
        } else if (op=="closed") { ui.quit(); return; }
        else ui.control(op,args);
        ui.send({id,std::move(result)});
    } catch (const std::exception& e) {
        ui.send({id,nullptr,e.what()});
    }
}
