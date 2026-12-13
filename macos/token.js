const $ = id => document.getElementById(id);
window.sg.hasToken().then(h => { $('st').textContent = h ? 'Token jest zapisany. Wklej nowy, aby go zastąpić.' : 'Brak zapisanego tokenu.'; });
$('ok').onclick = async () => { const ok = await window.sg.saveToken($('t').value); $('st').textContent = ok ? 'Zapisano.' : 'Nie udało się zapisać tokenu.'; if (ok) window.close(); };
$('clr').onclick = async () => { await window.sg.saveToken(''); $('st').textContent = 'Token usunięty.'; };
$('cancel').onclick = () => window.close();
$('t').addEventListener('keydown', e => { if (e.key === 'Enter') $('ok').click(); });
