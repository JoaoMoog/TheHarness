/**
 * As palavras de "Como os agentes trabalham" (`t.agentSupport`), em Ajustes:
 * o ajudante de leitura, a memória que vira nota do Cérebro, as skills do
 * projeto e o Maestro consultado pelo Copilot do VS Code.
 */
export const agentSupportTexts = {
  title: 'Como os agentes trabalham',
  lead: 'Tudo pelo GitHub Copilot da sua conta. Nada aqui muda código ou cards sozinho.',
  helper: 'Ajudante de leitura',
  helperHint: 'Os agentes que leem muito código pedem a um modelo barato para procurar e recebem só o resumo. O modelo dele fica na tela Agentes.',
  memory: 'Agentes sugerem o que aprenderam',
  memoryHint: 'Como rodar os testes, uma armadilha do código: vira uma sugestão no Cérebro, em "Para conferir". Só vale depois que alguém aprova.',
  skills: 'Skills do projeto',
  skillsHint:
    'Os agentes usam os arquivos SKILL.md das pastas .github/skills dos repositórios e da pasta skills do Cérebro (uma subpasta com o nome do sistema vale só para ele). Cada skill só é lida quando o agente precisa.',
  openBrainFolder: 'Abrir a pasta do Cérebro',
  mcp: 'O Copilot do VS Code consulta o Maestro',
  mcpHint: 'Um endereço só deste computador, com senha, para o Copilot do VS Code perguntar “o que falta no card 123?” ou “o que sobe hoje?”. Só leitura.',
  mcpCopy: 'Copiar configuração do VS Code',
  mcpCopied: 'Configuração copiada. Cole no mcp.json do VS Code (Ctrl+Shift+P › MCP: Open User Configuration).',
  mcpStarting: 'Ligando… tente de novo em instantes.',
  mcpWhere: (url: string) => `Ouvindo em ${url}`,
};
