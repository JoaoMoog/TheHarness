@echo off
rem O Azure CLI de mentira para os testes, no Windows.
node "%~dp0..\fake-az.mjs" %*
