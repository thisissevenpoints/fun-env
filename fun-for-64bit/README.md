# fun-for-64bit — Fun 9.5.8（64 位）+ fun-ui

64 位 Windows 运行时，**fun-ui 可用**（jCAL / fCAL 双向已验证）。

- `fun.exe`：自编译 x64 运行时（含 `-dFunUI` 的 UI 后端，源码见 `fun-env/_reference/fun-src`）。
- `libwv2.dll` + `WebView2Loader.dll`：64 位 WebView2 宿主（FreePascal/Lazarus 编译）。
- `lib/`：标准库 + `lib-ui2*.fun` + `lib-fd-dispatcher*.fun`。
- `js/`：`fd.js` / `fun-bridge.js` / `z-data.min.js`。
- `ffi.dll / libtcc.dll / pcre3.dll / zlib.dll`：运行时依赖。

## 使用

```fun
var pump = 'libwv2.dll'.getapi('Wv2Pump', ':i');
use 'lib-ui2.fun';
use 'lib-fd-dispatcher.fun';

class D = FdDispatcher()
  fun fd_echo(args) result = 'echo:' & args[0]; end fun;
end class;

var f = Ui2Form('标题', 900, 600, nil, nil);
f.dispatcher = D();
f.onReadyHook = fun() {
  var fdjs = 'js/fd.js'.load(); var br = 'js/fun-bridge.js'.load();
  var html = '<script>' & fdjs & '</script><script>' & br & '</script>'
           & '<script>setTimeout(()=>Fun("echo","hi"),400)</script>';
  f.Navigate('<html><head><meta charset="utf-8"></head><body>' & html & '</body></html>');
};
f.Show();
// 消息循环：pump.call(); ui.delay(20);
```

## 说明

官方 win-x64 构建未启用 `FunUI`，本体不含 UI 后端；本目录的 `fun.exe` 是用官方源码
（`fun-env/_reference/fun-src`）加 `-dFunUI`、用 FreePascal 编译的版本，并修复了
KOL/UI 在 x64 的若干问题（见该源码树）。
