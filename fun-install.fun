// ======================
// Register .fun and .foo
// ======================
// Run in the Path of Fun
// ======================
var reg =
'Windows Registry Editor Version 5.00

[HKEY_CLASSES_ROOT\.fun]
@="Fun"

[HKEY_CLASSES_ROOT\Fun]
@="Fun Source Code"

[HKEY_CLASSES_ROOT\Fun\DefaultIcon]
@="\"$regpath\\fun.exe\",0"

[HKEY_CLASSES_ROOT\Fun\Shell\Open\Command]
@="\"$regpath\\fun.exe\" \"%1\" -v %*"

[HKEY_CLASSES_ROOT\Fun\Shell\OpenU\Command]
@="\"$regpath\\funu.exe\" \"%1\" -v %*"

[HKEY_CLASSES_ROOT\Fun\Shell\Edit\Command]
@="\"$regpath\\funide.exe\" \"%1\" %*"

[HKEY_CLASSES_ROOT\.foo]
@="Foo"

[HKEY_CLASSES_ROOT\Foo]
@="Fun Object Output"

[HKEY_CLASSES_ROOT\Foo\DefaultIcon]
@="\"$regpath\\fun.exe\",1"

[HKEY_CLASSES_ROOT\Foo\Shell\Open\Command]
@="\"$regpath\\fun.exe\" \"%1\" -v %*"
';

var funpath = 'kernel32'.getapi('GetCommandLine', ':s').call()
              .match(/.*?(?=\\fun\.exe)/).value().replace(/"/g, '');
?. funpath;
if  funpath = '' then
  ?. 'Error: fun.exe not found!';
  exit;
end if;
var regpath = funpath.replace(/\\/g, '$0$0');
?. regpath;
(funpath & '\temp.reg').save(reg.eval());
