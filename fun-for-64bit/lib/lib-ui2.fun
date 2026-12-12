// Copyright (c) 2026 Zhang Weidong <zwd@funlang.org>
// SPDX-License-Identifier: MIT
//
// lib-ui2: WebView2 host form for the browser UI bridge. Handles message
// framing, compression and binary-safe transfer.

use 'lib-ui.fun';
use 'lib-base64.fun';
use 'lib-zlib.fun';
use 'lib-async.fun';

var MSG_ERROR   = 0;
var MSG_CREATED = 1;
var MSG_TITLE   = 2;
var MSG_BINARY  = 3;
var MSG_FCAL_RESULT = 5;       // fCAL result callback
var WMX_Async   = 0x765;

var @libwv2dll = 'libwv2.dll';

var _ui2form = nil;

fun Ui2WndProc(hwnd, msg, wp, lp)
  result = false;
  if _ui2form <> nil then
    case msg is
      when 0x765 do
        result = _ui2form['onEvent'](hwnd, wp, lp, 0);
      when 0x10 do
        _ui2form.OnClose();
      when 5 do
        if _ui2form.hWnd <> nil then
          _ui2form.main.Move(_ui2form.hWnd, 0, 0, lp bit and 0xffff, lp >> 16);
        end if;
    end case;
  end if;
end fun;

class Ui2Form = BaseForm()
  var main;
  var onReadyHook = nil;
  var _readyFn = nil;
  var _wv2ready      = false;
  var _compress         = false;
  var _compressMinSize  = 512;

  // ---------- Build the full send block (4-byte length header) ----------
  fun _buildBlock(data)
    var dataLen = data.length();
    var block;
    if _compress and dataLen >= _compressMinSize then
      var raw = deflate(data);
      if raw <> nil and raw.length() > 0 then
        var rawLen = raw.length();
        // Allocate the buffer and write the length header (bit 31 = compressed)
        block = 0.toChar().x(4 + rawLen);
        block[0.1] = rawLen bit and 0xFF;
        block[1.1] = (rawLen >> 8) bit and 0xFF;
        block[2.1] = (rawLen >> 16) bit and 0xFF;
        block[3.1] = ((rawLen >> 24) bit or 0x80) bit and 0xFF; // Set bit 31
        raw.move(block.toNum(-1) + 4, rawLen);  ?, dataLen; ?, '-[C]->'; ?. rawlen;
        return block;
      end if;
    end if;
    // Uncompressed
    block = 0.toChar().x(4 + dataLen);
    block[0.1] = dataLen bit and 0xFF;
    block[1.1] = (dataLen >> 8) bit and 0xFF;
    block[2.1] = (dataLen >> 16) bit and 0xFF;
    block[3.1] = (dataLen >> 24) bit and 0xFF;
    data.move(block.toNum(-1) + 4, dataLen);
    return block;
  end fun;

  // ---------- Unpack: extract and decompress the payload from callback arguments ----------
  fun _unpackBlock(wParam, lParam)
    var buf = 0.toChar().x(lParam);
    wParam.move(buf.toNum(-1), lParam);
    if lParam < 4 then return ''; end if;
    var lenInfo = buf[0.1] bit or (buf[1.1] << 8) bit or (buf[2.1] << 16) bit or (buf[3.1] << 24);
    var actualLen = lenInfo bit and 0x7FFFFFFF;
    var compressed = (lenInfo bit and 0x80000000) <> 0;
    if actualLen = 0 or actualLen > lParam - 4 then return ''; end if;
    var payload = buf.substr(4, actualLen);
    if compressed then
      payload = inflate(payload); ?. payload.length();
    end if;
    return payload;
  end fun;

  fun onEvent(hwnd, msg, wParam, lParam)
    result = false;
    case msg is
      when MSG_ERROR do ?. 'WV2 error: ' & lParam;
      when MSG_CREATED do
        if this.onReadyHook <> nil then this.onReadyHook(); end if;
        user32.getapi('SetParent', 'ii:i').call(this.hWnd, this.main.f.hwnd());
        this.ShowMax();
      when MSG_TITLE do
        var cap = ' '.x(4096);
        var cn = 'libwv2.dll'.getapi('Wv2Take', 'si:i').call(cap, 4096);
        if cn > 0 then
          this.main.setCaption(cap.substr(0, cn));
        end if;
      when MSG_BINARY do
        // The payload lives in the DLL queue; lParam is its index.
        var buf = ' '.x(65536);
        var n = 'libwv2.dll'.getapi('Wv2Take', 'si:i').call(buf, 65536);
        if n > 4 then
          // strip the 4-byte length header added by _buildBlock
          var payload = buf.substr(4, n - 4);
          if this.dispatcher <> nil then
            try
              var obj = payload.getJson(fd: true);
              if (obj <> nil) and (obj.type = 'fRET') then
                this.dispatcher.handleFret(payload);
              else
                this.dispatcher.process(payload);
              end if;
            except
              ?. '$@ @ $@@()'.eval();
            end try;
          else
            this.onBinary(payload);
          end if;
        end if;
      when MSG_FCAL_RESULT do
        // Handle an fCAL result
        var buf = 0.toChar().x(lParam);
        wParam.move(buf.toNum(-1), lParam);
        if lParam < 4 then return; end if;
        var retLen = buf[0.1] bit or (buf[1.1] << 8) bit or (buf[2.1] << 16) bit or (buf[3.1] << 24);
        if retLen = 0 or retLen > lParam - 4 then return; end if;
        var retPayload = buf.substr(4, retLen);
        if this.dispatcher <> nil then
          this.dispatcher.handleFret(retPayload);
        else
          this.onBinary(retPayload);
        end if;
    end case;
  end fun;

  fun Show(main)
    _ui2form = this;
    this._readyFn = this.onReady;
    this.main = main or Form(caption, onMsg: Ui2WndProc.@toCallback(nil, 'iiii:i', true));
    this.main.f.show();
    // The WebView2 loader must be created before the native window, and the
    // form (this.main) must exist before Init can fire its callbacks.
    @libwv2dll.getapi('Init', 'c:i').call(onEvent.@toCallback(this, 'iiii:i', true, thread: true));
    _wv2ready = true;
    var mw = this.main.f.hwnd() + 0;
    var dd = 'libwv2.dll';
    this.hWnd = dd.getapi('Show', 'i:i').call(mw);
    if this.dispatcher <> nil then
      var self = this;
      this.dispatcher.setSendRaw( data -> self.PostData(data) );
      this.dispatcher.setSendFCAL( (data, maxRetSize) -> self.CallJSViaScript(data) );
      this.onInitDispatch?(this.dispatcher);
    end if;
  end fun;

  fun onReady() end fun;
  fun onBinary(data) end fun;

  fun Navigate(url)
    @libwv2dll.getapi('Navigate', 's:i').call(url);
  end fun;

  // Send a payload, with an optional negative maxRetSize for the fCAL response buffer
  fun PostData(data, maxRetSize)
    var block = this._buildBlock(data);
    // jCAL replies travel as a framed block. The native shared-buffer path is
    // unreliable in this build, so hand the block to the page via ExecScript.
    if maxRetSize = nil or maxRetSize <= 0 then
      var b64 = Str2Base64(block);
      this.ExecScript('window.__funRecvBytes("' & b64 & '")');
      return;
    end if;
    var len = block.length();
    if maxRetSize > 0 then
      len = max(len, maxRetSize) * -1;
    end if;
    @libwv2dll.getapi('PostData', 'ii:i').call(block.toNum(-1), len);
  end fun;

  fun ExecScript(script)
    @libwv2dll.getapi('ExecScript', 's:i').call(script);
  end fun;

  // fCAL: hand the framed call to the page; the page replies with a fRET block.
  fun CallJSViaScript(data)
    var block = this._buildBlock(data);
    var b64 = Str2Base64(block);
    this.ExecScript('window.__funRecvFCAL("' & b64 & '")');
    result = 1;
  end fun;

  fun OnClose()
    if this.hWnd then
      @libwv2dll.getapi('Close', ':i').call();
    end if;
    if _wv2ready then
      @libwv2dll.getapi('Free', ':i').call();
      _wv2ready = false;
    end if;
    base.OnClose();
  end fun;

  fun onMessage(hwnd, message, wParam, lParam) end fun;
  fun onMainMsg(hwnd, message, wParam, lParam)
    result = false;
    try
      case message is
        when 5 do // WM_SIZE
          if this.hWnd <> nil then
            this.main.Move(this.hWnd, 0, 0, lParam bit and 0xffff, lParam >> 16);
          end if;
        when 0x10 do // WM_CLOSE
          this.OnClose();
        when WMX_Async do
          // Events from libwv2 arrive as window messages (wParam = message id).
          result = this.onEvent(hwnd, wParam, lParam, 0);
        else
          result = this.onMessage(hwnd, message, wParam, lParam);
      end case;
    except
      ?. '$@ @ $@@()'.eval();
    end try;
  end fun;

  fun setCompress(flag, minSize)
    _compress = flag;
    if minSize <> nil then _compressMinSize = minSize; end if;
  end fun;
end class;
