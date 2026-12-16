#!/bin/bash
# Składa jeden plik HTML: wkleja shared/*.js, web/*.js i panels/*.js do index.html
cd "$(dirname "$0")"
python3 - "$@" <<'PY'
import glob, sys
h = open('index.html').read()
core = '\n'.join(open(f).read() for f in ('../shared/fx.js', '../shared/market.js', '../shared/strategies.js', '../shared/schedule.js', '../shared/trailing.js', '../shared/sltp.js', '../shared/backtest.js', '../shared/charttf.js', 'core.js', 'verdict.js', 'journal.js', 'layout.js', 'ticket.js'))
panels = '</script>\n<script>'.join(open(f).read() for f in sorted(glob.glob('panels/*.js')))
app = open('app.js').read()
for k, v in (('CORE', core), ('PANELS', panels), ('APP', app)):
    tag = '<script>/*%s*/</script>' % k
    assert tag in h, tag
    h = h.replace(tag, '<script>' + v + '</script>')
open(sys.argv[1] if len(sys.argv) > 1 else 'dist.html', 'w').write(h)
PY
