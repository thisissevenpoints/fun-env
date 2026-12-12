# fun-env — Fun 语言 Windows 环境（总合留档）

```
fun-env/
├─ fun-for-32bit/   Fun 9.5.7（32 位）+ fun-ui
└─ fun-for-64bit/   Fun 9.5.8（64 位，自编译含 FunUI）+ fun-ui
```

两套都是**完整可用的 fun-ui 环境**（jCAL / fCAL 双向验证通过）。

## fun-for-32bit
官方 32 位运行时（含 `ui` 库）+ 32 位 `libwv2.dll`（FPC 编译）+ 适配版
`lib-ui2.fun` / `fun-bridge.js`。内含 submodule：`fun-ui`（含 FPC 编译 libwv2
与 fun.exe 宿主桥的复刻库）、`z-data`、`WebView4Delphi`。

## fun-for-64bit
官方 win-x64 不含 `FunUI`，这里用官方源码加 `-dFunUI` 自编译 x64 运行时，
并配 64 位 `libwv2.dll`。源码与全部适配见 `fun-env/_reference/fun-src`（本地）。

## 克隆
```bash
git clone --recurse-submodules https://github.com/thisissevenpoints/fun-env.git
```

## 背景
官方 fun-ui 的 Windows 传输依赖 Delphi 的 `libwv2.dll`（不发布预编译）。
32 位这套用 FreePascal/Lazarus 重编译，并适配 fun.exe 的回调/消息机制。
64 位进一步从 fun 源码启用 `FunUI` 自编译运行时（官方 x64 未启用），
修复了 KOL/UI 在 x64 的若干问题。
