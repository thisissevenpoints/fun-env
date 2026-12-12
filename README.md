# fun-env — Fun 语言 Windows 环境（总合留档）

所有 Fun 相关事物都在本仓库，下分两个自包含目录：

```
fun-env/
├─ fun-for-32bit/   Fun 9.5.7（32 位）+ fun-ui（jCAL/fCAL 可用）
└─ fun-for-64bit/   Fun 9.5.8（64 位，纯脚本；无 fun-ui）
```

## fun-for-32bit

`fun.exe` 32 位（含 `ui` 库）+ 32 位 `libwv2.dll` + 适配版 `lib-ui2.fun`/`fun-bridge.js`。
fun-ui 的 jCAL/fCAL 双向已验证。内含 submodule：

- `fun-ui` → `thisissevenpoints/fun-ui-fpc-port`（含 FPC 编译 libwv2 与 fun.exe 宿主桥的复刻库）
- `z-data` → `Funlang/z-data`
- `WebView4Delphi` → `salvadordf/WebView4Delphi`

## fun-for-64bit

`fun.exe` 64 位（Fun 9.5.8）+ 64 位 `libwv2.dll`（留档）。
**fun-ui 不可用**：官方 64 位构建未启用 `FunUI`（UI 后端为 IE + KOL，需 Delphi）。

## 克隆

```bash
git clone --recurse-submodules https://github.com/thisissevenpoints/fun-env.git
```

## 背景

官方 fun-ui 的 Windows 传输依赖 Delphi 2006 的 `libwv2.dll`（不发布预编译）。
32 位这套用 FreePascal/Lazarus 重编译，并适配了 fun.exe 的回调/消息机制
（DLL 经 `PostMessage` 投递事件，jRET/fCAL 经 `ExecScript`+base64）。
详见 `fun-for-32bit/fun-ui`（复刻库）。

## 许可

各组成部分遵循其上游许可（Fun / fun-ui / z-data / WebView4Delphi）。
