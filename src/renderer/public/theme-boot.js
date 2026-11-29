// Roda antes de o app carregar, para que uma escolha guardada de claro ou escuro
// nunca mostre o outro tema de relance. É pequeno e sem dependências de propósito.
try {
  var choice = localStorage.getItem('harness-theme');
  if (choice === 'light' || choice === 'dark') {
    document.documentElement.setAttribute('data-theme', choice);
    // Diz ao app que este valor é a escolha guardada da pessoa, não algo que uma página hospedeira definiu.
    document.documentElement.setAttribute('data-theme-source', 'stored');
  }
} catch (error) {
  // O armazenamento pode estar bloqueado; aí a página segue o tema do sistema.
}
