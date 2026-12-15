# Como refazer o tutorial em vídeo

O tutorial (`docs/video-tutorial/index.html`) é uma página HTML com player próprio:
18 capítulos, 165 passos, telas reais do app com dados de exemplo e narração em
português. Abra o `index.html` no navegador; não precisa de servidor.

Quando uma tela muda, refaça só os capítulos afetados.

1. Na raiz do repositório: `npm run build:web` e
   `npx vite preview --config vite.web.config.ts --port 5190 --strictPort`.
2. Aqui em `fontes/`: `node capture.mjs [capítulos]` (sem nada, grava todos).
   Use `CHROME=<caminho do Chrome>` se o Playwright não achar o navegador.
   Os ids dos capítulos estão em `roteiro.mjs` (`sala`, `pedidos`, `navegar`…).
   Uma linha `FALHOU` diz qual destaque ou clique não achou a tela.
3. `node chapters.mjs` (só quando mudar a lista de capítulos).
4. Narração: `python -I gen.py` (precisa de `pip install kokoro-onnx soundfile`,
   do `ffmpeg`, e dos arquivos `kokoro-v1.0.onnx` e `voices-v1.0.bin` do projeto
   kokoro-onnx no GitHub, numa pasta `kokoro/` ou em `KOKORO_DIR`). Só refaz as
   falas que mudaram.
5. `python3 build.py`: gera `../index.html`, `../img` e `../audio` e apaga o que
   sobrou.

Arquivos:

- `roteiro.mjs`: o que se fala em cada passo, o que clicar e o que destacar.
- `capture.mjs`: tira as telas (relógio fixo em 15/12 10:40, tema escuro).
- `gen.py`: narração (voz pf_dora; a lista `REP` escreve termos em inglês como se fala).
- `build.py` + `template.html`: monta a página do player.
- `telas-fora/`: prints do capítulo "Fora da tela" (barra de tarefas e lupa do Windows).
