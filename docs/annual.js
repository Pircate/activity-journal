const version = new URL(import.meta.url).searchParams.get('v');
const {initializeAnnualPage} = await import('./annual.mjs' + (version ? '?v=' + version : ''));
const initial = JSON.parse(document.getElementById('annual-data').textContent);
initializeAnnualPage(initial, {name:initial.name, brand:initial.brand});
