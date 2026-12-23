"""把静态网页打包到 dist，无运行时依赖。"""
from pathlib import Path
import runpy,shutil
root=Path(__file__).resolve().parent
revision=runpy.run_path(str(root/'prepare.py'))['revision']
dest=root/'dist';dest.mkdir(exist_ok=True)
(dest/'index.html').write_text((root/'index.html').read_text().replace('{{revision}}',revision))
for name in ['style.css','app.mjs','backup.mjs','waveform.mjs','listening.mjs','core.mjs','home.mjs','network.mjs','storage.mjs','sw.js','manifest.webmanifest','_headers','health.txt']:
    shutil.copyfile(root/name,dest/name)
shutil.copytree(root/'assets',dest/'assets',dirs_exist_ok=True)
print(dest)
