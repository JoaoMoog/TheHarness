// Runs before the app loads, so a saved choice of light or dark never flashes
// the other theme first. Kept tiny and dependency-free on purpose.
try {
  var choice = localStorage.getItem('harness-theme');
  if (choice === 'light' || choice === 'dark') {
    document.documentElement.setAttribute('data-theme', choice);
    // Tells the app this value is the person's saved choice, not something a host page set.
    document.documentElement.setAttribute('data-theme-source', 'stored');
  }
} catch (error) {
  // Storage can be blocked; the page then follows the system theme.
}
