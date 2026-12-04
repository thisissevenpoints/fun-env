@echo off
@echo ======================
@echo Register .fun and .foo
@echo ======================
@echo Run in the Path of Fun
@echo ======================
@echo.

"%cd%"\fun.exe fun-install.fun
regedit -s "%cd%\temp.reg"
del "%cd%"\temp.reg /q
