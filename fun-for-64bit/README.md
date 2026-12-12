# fun-for-64bit — Fun 9.5.8（64 位，纯脚本）

64 位 Windows 运行时。**不含 fun-ui**：官方 64 位构建未启用 `FunUI`，
`'ui'.getlib()` 为 `nil`，`Ui2Form` 无法工作（UI 后端是 IE + KOL，Delphi 专属）。

- `fun.exe` / `fun-safe.exe` / `fun-mt.exe`：64 位运行时（stable / safe / 多线程）。
- `ffi.dll` / `libtcc.dll` / `pcre3.dll` / `zlib.dll`：64 位依赖。
- `lib/` / `demo/` / `js/`：标准库与示例。
- `libwv2.dll` + `WebView2Loader.dll`：64 位 WebView2 宿主（已编译留档，待有 UI 的 64 位运行时后可用）。

## 使用

```bat
fun.exe demo\fun.fun
```

普通脚本、FFI、JIT、asm、regex、tcc 均可用；**fun-ui 不可用**（无 `ui` 库）。
