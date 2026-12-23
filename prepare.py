"""生成网页设计常量及官方 Material 图标，不下载课程或音频。"""
from pathlib import Path
import hashlib,json,shutil,re
root=Path(__file__).resolve().parent
out=root/'assets';out.mkdir(exist_ok=True)
t=json.loads((root/'doc/design-tokens.json').read_text());icons=json.loads((root/'doc/icon-map.json').read_text())['icons']
css='/* 自动生成：doc/design-tokens.json */\n'
def theme_rules(colors):
 css=''
 for theme in ('light','dark'):
  declarations=''.join(f'--{k}:{v[theme]};' for k,v in colors.items() if isinstance(v,dict) and theme in v)
  rules=':root{'+declarations+'}'
  css+=(rules if theme=='light' else '@media(prefers-color-scheme:dark){'+rules+'}')+'\n'
 return css
css+=theme_rules(t['color'])
css+='@media(prefers-contrast:more){\n'+theme_rules(t['color']['highContrast'])+'}\n'
(out/'theme.css').write_text(css)
wave=t['component']['audioWaveform']
(out/'design.mjs').write_text('export const palette='+json.dumps(t['contentPalette'])+';\nexport const icons='+json.dumps(icons)+';\nexport const waveform='+json.dumps({k:wave[k] for k in ('spectrumGain','spectrumExponent')})+';\n')
for p in (root/'doc/icons-material').glob('*.svg'):shutil.copyfile(p,out/p.name)

style=(root/'style.template.css').read_text()
style=style.replace('{{pressedOpacity}}', str(t['motion']['pressedOpacity']))
base_px = float(t['_pwa']['dimensions']['size17px'].removesuffix('px'))
style = style.replace('{{baseFontPercent}}', f'{base_px / 16 * 100:g}%')
for key,value in t['_pwa']['dimensions'].items():style=style.replace('{{'+key+'}}',value)
style=style.replace('{{accent}}',t['_pwa']['accent'])
for key,value in t['_pwa']['downloadButton'].items():
 style=style.replace('{{downloadButton.'+key+'}}',str(value))
seek=t['component']['playerSeek']
style=style.replace('{{seekMotion}}', f"{seek['durationMs']}ms cubic-bezier({seek['curveX1']},0,{seek['curveX2']},1)")
for group, keys in [('homeUpdate', ['coverToTitle', 'metaGap', 'actionsGap', 'timeGap']),
                    ('searchHistory', ['gap', 'paddingH', 'paddingV', 'radius']),
                    ('playerSeek', ['idleHeight', 'activeHeight', 'timeGap', 'lift']),
                    ('banner', ['height', 'radius', 'paddingH', 'bottomGap']),
                    ('appNotice', ['paddingV', 'actionGap', 'compactPaddingV', 'inlineCloseGap', 'controlSize', 'closeIconSize'])]:
 for key in keys:
  style=style.replace('{{'+group+'.'+key+'}}', f"{t['component'][group][key]:g}px")
for key,val in t['component']['seriesHeader']['playButton'].items():
 if isinstance(val,(float,int)):
  value=f'{val*100:g}%' if key.endswith('Opacity') else f'{val:g}px'
  style=style.replace('{{course.'+key+'}}',value)
play=t['_pwa']['coursePlay']
for prefix,values in [('webPlay',play),('desktopPlay',t['component']['seriesHeader']['playButton']['desktop']),('wave',wave)]:
 for key,value in values.items():
  if not isinstance(value,(float,int)): continue
  css_value=f'{value:g}px'
  if key=='fontSize': css_value=f'{value/16:g}rem'
  if key=='fontWeight': css_value=str(value)
  if key=='lineHeight': css_value=f"{value/values['fontSize']:.6g}"
  style=style.replace('{{'+prefix+'.'+key+'}}',css_value)
for role in ['listRowTitle', 'homeUpdateMeta', 'seriesCompletion','bannerText', 'bannerAction', 'appNoticeText', 'appNoticeAction']:
 font=t['font']['style'][role]
 for key,value in {'size':f"{font['size']/16:g}rem", 'weight':str(font['weight']),
                   'lineHeight':f"{font['lineHeight']/font['size']:g}"}.items():
  style=style.replace('{{'+role+'.'+key+'}}',value)
(root/'style.css').write_text('/* 自动生成：style.template.css 与 doc/design-tokens.json */\n'+style)

version=(root/'Version.xcconfig').read_text()
marketing=re.search(r'^MARKETING_VERSION = (.+)$',version,re.M).group(1)
build=re.search(r'^CURRENT_PROJECT_VERSION = (.+)$',version,re.M).group(1)
(out/'version.mjs').write_text('export const version='+json.dumps(marketing)+';\nexport const build='+json.dumps(build)+';\n')

# 安装时一次备齐所有页面的图标，安装用 PNG 在浏览器需要时单独缓存。
files = ['index.html', 'manifest.webmanifest', 'style.css']
files += sorted(p.name for p in root.glob('*.mjs'))
files += sorted(str(p.relative_to(root)) for p in out.iterdir() if p.suffix in {'.css', '.svg', '.mjs'})
template = (root / 'sw.template.js').read_text()
digest = hashlib.sha256(template.encode())
for name in files + sorted(str(p.relative_to(root)) for p in out.glob('*.png')):
    digest.update(name.encode())
    digest.update((root / name).read_bytes())
revision = digest.hexdigest()[:16]
checksums = {name: hashlib.sha256((root/name).read_bytes()).hexdigest()
             for name in files if name.endswith(('.mjs', '.css'))}
worker = template.replace('{{files}}', json.dumps(files, indent=2)).replace('{{revision}}', revision)
worker = worker.replace('{{checksums}}', json.dumps(checksums, indent=2))
(root / 'sw.js').write_text('// 自动生成：sw.template.js 与界面资源\n' + worker)
