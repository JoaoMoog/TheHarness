"""Gera o modelo minúsculo que os testes da IA local carregam: um arquivo GGUF de
verdade, que o motor (llama.cpp, pelo node-llama-cpp) aceita, pequeno o bastante
para ficar no repositório (uns 200 KB).

Ele não sabe nada: os pesos são aleatórios, a partir de uma semente fixa. Os
testes só conferem que ele carrega, que uma resposta presa a um formato JSON é um
JSON válido e que um embedding tem o tamanho certo; nunca o que ele diz.

    python3 -m venv .venv-gguf && .venv-gguf/bin/pip install gguf==0.17.1 numpy
    .venv-gguf/bin/python -I scripts/make-tiny-gguf.py tests/fixtures/tiny.gguf

Rodando de novo com as mesmas versões, ele grava os mesmos bytes.
"""

import sys

import gguf
import numpy as np

SEED = 20261126
EMBEDDING = 64
FEED_FORWARD = 128
HEADS = 4
CONTEXT = 2048

# O formato de conversa do Qwen e de muitos modelos pequenos (ChatML), para que o
# motor escolha o mesmo tipo de chat wrapper que escolhe para os modelos de verdade.
CHATML = (
    "{% for message in messages %}"
    "{{'<|im_start|>' + message['role'] + '\n' + message['content'] + '<|im_end|>' + '\n'}}"
    "{% endfor %}"
    "{% if add_generation_prompt %}{{ '<|im_start|>assistant\n' }}{% endif %}"
)


def vocabulary():
    """Peças do SentencePiece: desconhecido, início, fim, os 256 bytes (para dar
    para escrever qualquer texto e qualquer JSON), depois a marca de início de
    palavra e o ASCII imprimível."""
    tokens, scores, kinds = [], [], []

    def add(text, score, kind):
        tokens.append(text)
        scores.append(score)
        kinds.append(kind)

    add("<unk>", 0.0, gguf.TokenType.UNKNOWN)
    add("<s>", 0.0, gguf.TokenType.CONTROL)
    add("</s>", 0.0, gguf.TokenType.CONTROL)
    for byte in range(256):
        add(f"<0x{byte:02X}>", 0.0, gguf.TokenType.BYTE)
    add("▁", -1.0, gguf.TokenType.NORMAL)
    for code in range(33, 127):
        add(chr(code), -2.0, gguf.TokenType.NORMAL)
    return tokens, scores, kinds


def main(path):
    rng = np.random.default_rng(SEED)
    tokens, scores, kinds = vocabulary()
    words = len(tokens)

    writer = gguf.GGUFWriter(path, "llama")
    writer.add_name("harness-tiny")
    writer.add_description("Random weights, for tests only.")
    writer.add_context_length(CONTEXT)
    writer.add_embedding_length(EMBEDDING)
    writer.add_block_count(1)
    writer.add_feed_forward_length(FEED_FORWARD)
    writer.add_head_count(HEADS)
    writer.add_head_count_kv(HEADS)
    writer.add_rope_dimension_count(EMBEDDING // HEADS)
    writer.add_layer_norm_rms_eps(1e-5)
    writer.add_file_type(gguf.LlamaFileType.MOSTLY_F16)
    writer.add_tokenizer_model("llama")
    writer.add_token_list(tokens)
    writer.add_token_scores(scores)
    writer.add_token_types(kinds)
    writer.add_bos_token_id(1)
    writer.add_eos_token_id(2)
    writer.add_unk_token_id(0)
    writer.add_add_bos_token(True)
    writer.add_add_eos_token(False)
    writer.add_chat_template(CHATML)

    # Os shapes do numpy são o contrário dos do motor: (rows, columns) = (ne1, ne0).
    def weights(name, rows, columns):
        writer.add_tensor(name, (rng.standard_normal((rows, columns)) * 0.02).astype(np.float16))

    def norm(name):
        writer.add_tensor(name, np.ones(EMBEDDING, dtype=np.float32))

    weights("token_embd.weight", words, EMBEDDING)
    norm("output_norm.weight")
    weights("output.weight", words, EMBEDDING)
    norm("blk.0.attn_norm.weight")
    weights("blk.0.attn_q.weight", EMBEDDING, EMBEDDING)
    weights("blk.0.attn_k.weight", EMBEDDING, EMBEDDING)
    weights("blk.0.attn_v.weight", EMBEDDING, EMBEDDING)
    weights("blk.0.attn_output.weight", EMBEDDING, EMBEDDING)
    norm("blk.0.ffn_norm.weight")
    weights("blk.0.ffn_gate.weight", FEED_FORWARD, EMBEDDING)
    weights("blk.0.ffn_up.weight", FEED_FORWARD, EMBEDDING)
    weights("blk.0.ffn_down.weight", EMBEDDING, FEED_FORWARD)

    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: make-tiny-gguf.py <output.gguf>")
    main(sys.argv[1])
