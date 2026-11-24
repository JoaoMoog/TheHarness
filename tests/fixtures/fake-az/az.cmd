@echo off
rem The stand-in Azure CLI for the tests, on Windows.
node "%~dp0..\fake-az.mjs" %*
