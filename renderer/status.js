// Fills the status page from the query string main.js loads it with.
const params = new URLSearchParams(location.search);
const isError = params.get('error') === '1';

document.getElementById('title').textContent = params.get('title') || 'Starting…';
document.getElementById('detail').textContent = params.get('detail') || '';
document.getElementById('spinner').hidden = isError;
document.getElementById('actions').hidden = !isError;
document.body.classList.toggle('is-error', isError);

const desktop = window.rumiDesktop;
document.getElementById('logs').addEventListener('click', () => desktop && desktop.openLogs());
document.getElementById('restart').addEventListener('click', () => desktop && desktop.restart());
