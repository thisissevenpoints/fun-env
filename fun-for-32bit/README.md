# fun-for-32bit — Fun 9.5.7（32 位，含 fun-ui）

完整可用的 Windows fun-ui 环境。

- `fun.exe` / `funu.exe` / `funide.exe`：32 位运行时 / Unicode VM / IDE（含 `ui` 库）。
- `libwv2.dll` + `WebView2Loader.dll`：32 位 WebView2 宿主（FreePascal/Lazarus 编译）。
- `lib/`：Fun 标准库（9.5.8 源码，含适配版 `lib-ui2*.fun`、`lib-fd-dispatcher*.fun`）。
- `js/`：`fd.js` / `fun-bridge.js`（含 `__funRecvBytes`/`__funRecvFCAL`）/ `z-data.min.js`。
- `demo/`：Fun 示例（含 fun-ui 示例）。
- `fun-ui/`、`z-data/`、`WebView4Delphi/`：submodule（fun-ui 为含移植的复刻库）。

## 使用

```bat
fun.exe demo\fun.fun
```

fun-ui 脚本：`use 'lib-ui2.fun'`，派生 `Ui2Form`，设 `dispatcher` 与 `onReadyHook`，
`Show()` 后循环 `pump.call(); ui.delay(20);`（`pump = 'libwv2.dll'.getapi('Wv2Pump',':i')`）。
jCAL（JS→Fun）与 fCAL（Fun→JS）均已验证。

> 注意：fun-ui 官方 demo（`demo/fun-ui/*/app.fun`）是照 Unix `Ui2Proxy` API 写的，
> Windows 上需用 `Ui2Form` 方式改写。
