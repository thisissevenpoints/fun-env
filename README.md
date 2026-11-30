# fun-env — Fun 语言 Windows 开发环境（总合留档）

Fun 9.5.7 Windows 运行时 + 标准库 + fun-ui 浏览器 UI 层 + z-data + WebView4Delphi，
并把官方仅提供 Delphi 构建的 `libwv2.dll` 移植为 **FreePascal/Lazarus 32 位**可编译版本。

## 结构

```
fun-env/
├─ fun.exe / funu.exe / funide.exe     Fun 运行时 / Unicode VM / IDE
├─ libwv2.dll + WebView2Loader.dll     WebView2 宿主（FPC 编译）
├─ lib/                                Fun 标准库（含适配版 lib-ui2*.fun）
├─ js/                                 fd.js / fun-bridge.js / z-data.min.js
├─ demo/                               Fun 示例（含 fun-ui 示例）
├─ fun-ui/                             submodule → thisissevenpoints/fun-ui-fpc-port
├─ z-data/                             submodule → Funlang/z-data
└─ WebView4Delphi/                     submodule → salvadordf/WebView4Delphi
```

## 克隆

```bash
git clone --recurse-submodules https://github.com/thisissevenpoints/fun-env.git
```

## 构建 libwv2.dll（可选，仓库已含编译好的 32 位 DLL）

需要 32 位 Lazarus 4.8 / FPC 3.2.2（例如 `C:\lazarus32`），WebView2 Runtime 已安装。

```bash
cd fun-ui/src/prj/lib.wv2
# setenv.bat 指向 Fun 运行时与 WebView4Delphi；make-2006.bat 用 dcc32。
# FPC 构建见 fun-ui 复刻库的说明（fun-ui-fpc-port）。
```

## 使用（fun-ui，jCAL / fCAL 双向）

```fun
var pump = 'libwv2.dll'.getapi('Wv2Pump', ':i');
use 'lib-ui2.fun';
use 'lib-fd-dispatcher.fun';

class D = FdDispatcher()
  fun fd_echo(args) result = 'echo:' & (args[0] or ''); end fun;
end class;

var f = Ui2Form('标题', 900, 600, nil, nil);
f.dispatcher = D();
f.onReadyHook = fun() { /* Navigate 注入 fd.js + fun-bridge.js 的页面 */ };
f.Show();
// 消息循环：pump.call(); ui.delay(20);
```

## 移植说明

官方 fun-ui 的 Windows 传输依赖 Delphi 2006 构建的 `libwv2.dll`（不发布预编译、CI 不构建）。
本环境用 FPC 重编译，并适配 fun.exe 宿主：

- DLL 事件经 `PostMessage` 投递到 fun 窗口（fun 的 `@toCallback` 不能被原生 DLL 直接调用）；
- fun 侧用全局窗口过程接收，`onMsg` 用 `@toCallback(nil, ...)`；
- LCL-in-DLL：`uses Interfaces` 注册 WidgetSet + 无条件 `Application.Initialize`；
- jRET / fCAL 改走 `ExecScript` + base64（绕开 FPC 下 `PostSharedBufferToScript` 的 AV）。

修改集中在 `fun-ui` 复刻库（`fun-ui-fpc-port`），总库通过 submodule 引用。

## 许可

各组成部分遵循其上游许可（Fun / fun-ui / z-data / WebView4Delphi 均为 MIT 或兼容许可）。
