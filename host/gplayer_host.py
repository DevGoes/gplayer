#!/usr/bin/env python3
"""Host nativo do GPlayer: posiciona a janela de Picture-in-Picture do Chrome
ao lado da dock do Ubuntu (GNOME no Xorg ou no Wayland).

No Wayland o trabalho de mover a janela é feito pela extensão do GNOME Shell
em gnome-extension/ (ver ShellBackend).

O GNOME não deixa uma janela comum ocupar a faixa reservada pela dock, então
nos modos "na faixa da dock" a janela do PiP é marcada como
_NET_WM_WINDOW_TYPE_DOCK, o que permite colocá-la ali.

Protocolo: native messaging do Chrome (JSON com prefixo de 4 bytes).
"""
import ctypes
import json
import os
import re
import select
import signal
import struct
import subprocess
import sys
import time

FOLLOW_INTERVAL = 1.0   # s entre verificações da dock enquanto o PiP está aberto
STRIP_PRESETS = {'dock-left', 'dock-right', 'strip-left', 'strip-right'}
LOG = os.path.expanduser('~/.cache/gplayer-host.log')


def log(*a):
    try:
        os.makedirs(os.path.dirname(LOG), exist_ok=True)
        with open(LOG, 'a') as f:
            f.write(time.strftime('%H:%M:%S ') + ' '.join(str(x) for x in a) + '\n')
    except OSError:
        pass


# ---------------------------------------------------------------- mensagens
_buf = b''


def _read_exact(n, timeout):
    global _buf
    deadline = None if timeout is None else time.monotonic() + timeout
    while len(_buf) < n:
        wait = None if deadline is None else max(0, deadline - time.monotonic())
        r, _, _ = select.select([0], [], [], wait)
        if not r:
            return 'timeout'
        chunk = os.read(0, 65536)
        if not chunk:
            return None
        _buf += chunk
    out, _buf = _buf[:n], _buf[n:]
    return out


def read_msg(timeout=None):
    head = _read_exact(4, timeout)
    if head in (None, 'timeout'):
        return head
    body = _read_exact(struct.unpack('@I', head)[0], None)
    return None if body is None else json.loads(body)


def send_msg(obj):
    data = json.dumps(obj).encode()
    sys.stdout.buffer.write(struct.pack('@I', len(data)) + data)
    sys.stdout.buffer.flush()


# ---------------------------------------------------------------- X11 / GNOME
def run(*cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=3).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ''


def gset(key, schema='org.gnome.shell.extensions.dash-to-dock'):
    out = run('gsettings', 'get', schema, key).strip()
    return out.strip("'") if out else None


def monitors():
    mons = []
    for line in run('xrandr', '--current').splitlines():
        m = re.match(r'^(\S+) connected (primary )?(\d+)x(\d+)\+(\d+)\+(\d+)', line)
        if m:
            mons.append({'name': m.group(1), 'primary': bool(m.group(2)),
                         'w': int(m.group(3)), 'h': int(m.group(4)),
                         'x': int(m.group(5)), 'y': int(m.group(6))})
    return mons


def workarea():
    out = run('xprop', '-root', '_NET_WORKAREA')
    nums = [int(n) for n in re.findall(r'\d+', out.split('=', 1)[-1])] if '=' in out else []
    return dict(zip('xywh', nums[:4])) if len(nums) >= 4 else None


def dock_config():
    def num(v, d):
        try:
            return int(v)
        except (TypeError, ValueError):
            return d
    return {
        'position': (gset('dock-position') or 'BOTTOM').upper(),
        'iconSize': num(gset('dash-max-icon-size'), 48),
        'fixed': gset('dock-fixed') == 'true',
        'multiMonitor': gset('multi-monitor') == 'true',
        'connector': gset('preferred-monitor-by-connector'),
        'extend': gset('extend-height') == 'true',
    }


def pick_monitor(mons, cfg, wanted):
    if wanted and wanted != 'auto':
        for m in mons:
            if m['name'] == wanted:
                return m
    if cfg['connector']:
        for m in mons:
            if m['name'] == cfg['connector']:
                return m
    return next((m for m in mons if m['primary']), mons[0] if mons else None)


def capture(x, y, w, h):
    """Captura uma região da tela (já composta pelo GNOME)."""
    try:
        import gi
        gi.require_version('Gdk', '3.0')
        from gi.repository import Gdk
        pb = Gdk.pixbuf_get_from_window(Gdk.get_default_root_window(), x, y, w, h)
        if pb is None:
            return None
        return pb.get_pixels(), pb.get_rowstride(), pb.get_n_channels(), pb.get_width(), pb.get_height()
    except Exception as e:  # noqa: BLE001
        log('captura falhou', e)
        return None


def detect_dock(mon, strip_top, strip_h):
    """Mede a dock real (fundo arredondado no centro da faixa) por pixels.

    Varre a linha do meio da faixa vindo de cada borda até achar o fundo da
    dock. A dock é centralizada, então usa o lado mais próximo do centro
    (algo na faixa, como o próprio mini player, só pode afastar a borda).
    """
    cap = capture(mon['x'], strip_top, mon['w'], strip_h)
    if not cap:
        return None
    px, rs, n, w, h = cap

    def color(x, y):
        i = y * rs + x * n
        return px[i], px[i + 1], px[i + 2]

    def diff(a, b):
        return max(abs(a[0] - b[0]), abs(a[1] - b[1]), abs(a[2] - b[2]))

    def edge(y, xs):
        bg = color(xs[0], y)
        for x in xs:
            c = color(x, y)
            if diff(c, bg) > 16:
                step = 1 if xs[1] > xs[0] else -1
                if all(diff(color(x + step * k, y), c) <= 10 for k in range(1, 7)):
                    return x
        return None

    y = h // 2
    left = edge(y, list(range(1, w // 2)))
    right = edge(y, list(range(w - 2, w // 2, -1)))
    if left is None or right is None:
        return None
    half = min(w / 2 - left, right - w / 2)
    if half < 40 or half > w / 2 - 2:
        return None
    L = int(round(w / 2 - half))
    R = int(round(w / 2 + half))

    # Topo e base visíveis da dock. Os cantos são bem arredondados, então mede
    # em colunas mais para dentro (os ícones não encostam nas bordas).
    bg = color(max(L - 6, 0), y)
    tops, bottoms = [], []
    for cx in (L + 40, w // 2, R - 40):
        if 0 <= cx < w:
            tops.append(next((yy for yy in range(0, y) if diff(color(cx, yy), bg) > 16), 0))
            bottoms.append(next((yy for yy in range(h - 1, y, -1) if diff(color(cx, yy), bg) > 16), h - 1))
    top, bottom = min(tops), max(bottoms)
    return {'x': mon['x'] + L, 'w': R - L, 'y': strip_top + top, 'h': bottom - top + 1, 'detected': True}


def dock_geometry(mon, cfg):
    """Faixa reservada pela dock e retângulo visível da dock (só dock embaixo)."""
    if cfg['position'] != 'BOTTOM':
        return None
    bottom = mon['y'] + mon['h']
    wa = B.workarea(mon)
    strip_h = 0
    if wa and cfg['fixed']:
        strip_h = bottom - (wa['y'] + wa['h'])
    if not (12 <= strip_h <= 200):
        strip_h = cfg['iconSize'] + 34
    strip_top = bottom - strip_h
    dock = B.detect_dock(mon, strip_top, strip_h)
    if not dock:
        favs = run('gsettings', 'get', 'org.gnome.shell', 'favorite-apps').count('.desktop')
        w = (favs + 2) * (cfg['iconSize'] + 17) + 30
        w = mon['w'] if cfg['extend'] else min(w, mon['w'] - 40)
        h = strip_h - 8
        dock = {'x': mon['x'] + (mon['w'] - w) // 2, 'w': w, 'y': strip_top + 2, 'h': h, 'detected': False}
    return {'stripTop': strip_top, 'stripH': strip_h, 'dock': dock}


# ---------------------------------------------------------------- janelas
def win_info(wid):
    props = run('xprop', '-id', wid, 'WM_NAME', 'WM_CLASS', '_NET_WM_STATE', '_NET_WM_WINDOW_TYPE',
                '_GTK_FRAME_EXTENTS')
    if not props:
        return None
    geo = run('xwininfo', '-id', wid)
    g = {}
    for k, pat in (('x', r'Absolute upper-left X:\s+(-?\d+)'), ('y', r'Absolute upper-left Y:\s+(-?\d+)'),
                   ('w', r'Width:\s+(\d+)'), ('h', r'Height:\s+(\d+)')):
        m = re.search(pat, geo)
        if not m:
            return None
        g[k] = int(m.group(1))
    name = re.search(r'WM_NAME\([^)]*\) = "(.*)"', props)
    cls = re.search(r'WM_CLASS\([^)]*\) = (.*)', props)
    ext = re.search(r'_GTK_FRAME_EXTENTS\(CARDINAL\) = (\d+), (\d+), (\d+), (\d+)', props)
    g['ext'] = tuple(int(v) for v in ext.groups()) if ext else (0, 0, 0, 0)   # esq, dir, topo, base (sombra)
    g.update(id=wid, name=name.group(1) if name else '', cls=cls.group(1) if cls else '',
             above='_NET_WM_STATE_ABOVE' in props, dock='_NET_WM_WINDOW_TYPE_DOCK' in props)
    return g


def find_pip(geom, prefer=None):
    """Acha a janela do PiP do Chrome pela posição/tamanho informados pela página."""
    if prefer:
        info = win_info(prefer)
        if info:
            return info
    out = run('xprop', '-root', '_NET_CLIENT_LIST_STACKING')
    ids = re.findall(r'0x[0-9a-fA-F]+', out)
    dpr = geom.get('dpr', 1) or 1
    cands = []
    for wid in reversed(ids):
        info = win_info(wid)
        if not info:
            continue
        chrome_like = (not info['cls']) or 'chrom' in info['cls'].lower()
        if not chrome_like or not (info['above'] or info['dock']):
            continue
        score = (abs(info['w'] - geom['ow'] * dpr) + abs(info['h'] - geom['oh'] * dpr)
                 + abs(info['x'] - geom['x'] * dpr) + abs(info['y'] - geom['y'] * dpr))
        if 'GPlayer' in info['name'] or (geom.get('title') and info['name'] == geom['title']):
            score -= 1000
        cands.append((score, info))
    cands.sort(key=lambda c: c[0])
    log('candidatos', [(s, i['id'], i['name'][:40], i['x'], i['y'], i['w'], i['h']) for s, i in cands], 'geom', geom)
    if cands and cands[0][0] <= 160:
        return cands[0][1]
    # O Chrome só mantém um PiP de documento aberto: se só há uma janela candidata, é ela.
    if len(cands) == 1:
        return cands[0][1]
    return None


# ------------------------------------------------- área de clique da dock
# A Ubuntu Dock (dash-to-dock) captura os cliques numa faixa centralizada com
# "height-fraction" × largura do monitor (90% por padrão), bem maior que a parte
# visível. Enquanto o mini player está na faixa da dock, a fração é reduzida só o
# suficiente para liberar o player; o valor original fica salvo em arquivo e volta
# ao fechar (ou na próxima vez que o host abrir, se ele tiver caído).
DTD = 'org.gnome.shell.extensions.dash-to-dock'
FRACTION_FILE = os.path.expanduser('~/.cache/gplayer-dock-fraction')


def _get_fraction():
    try:
        return float(gset('height-fraction'))
    except (TypeError, ValueError):
        return None


def free_dock_input(target):
    cur = _get_fraction()
    if cur is None:
        return
    try:
        with open(FRACTION_FILE) as f:
            orig = float(f.read())
    except (OSError, ValueError):
        orig = cur
        with open(FRACTION_FILE, 'w') as f:
            f.write(repr(cur))
    target = round(max(0.2, min(target, orig)), 4)
    if abs(cur - target) > 0.002:
        run('gsettings', 'set', DTD, 'height-fraction', str(target))
        log('dock height-fraction', cur, '->', target, '(original', orig, ')')


def restore_dock_input():
    try:
        with open(FRACTION_FILE) as f:
            orig = float(f.read())
    except (OSError, ValueError):
        return
    if abs((_get_fraction() or orig) - orig) > 0.0005:
        run('gsettings', 'set', DTD, 'height-fraction', repr(orig))
        log('dock height-fraction restaurado', orig)
    try:
        os.remove(FRACTION_FILE)
    except OSError:
        pass


def set_type(wid, dock):
    t = '_NET_WM_WINDOW_TYPE_DOCK' if dock else '_NET_WM_WINDOW_TYPE_NORMAL'
    run('xprop', '-id', wid, '-f', '_NET_WM_WINDOW_TYPE', '32a', '-set', '_NET_WM_WINDOW_TYPE', t)


# ---------------------------------------------------------------- recorte (X Shape)
class _XRect(ctypes.Structure):
    _fields_ = [('x', ctypes.c_short), ('y', ctypes.c_short),
                ('width', ctypes.c_ushort), ('height', ctypes.c_ushort)]


_xs = None


def _xshape():
    global _xs
    if _xs is None:
        try:
            x11 = ctypes.cdll.LoadLibrary('libX11.so.6')
            xext = ctypes.cdll.LoadLibrary('libXext.so.6')
            x11.XOpenDisplay.restype = ctypes.c_void_p
            x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
            x11.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]
            x11.XSetErrorHandler.argtypes = [ctypes.c_void_p]
            xext.XShapeCombineRectangles.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_int,
                                                     ctypes.c_int, ctypes.POINTER(_XRect), ctypes.c_int,
                                                     ctypes.c_int, ctypes.c_int]
            xext.XShapeCombineMask.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_int,
                                               ctypes.c_int, ctypes.c_ulong, ctypes.c_int]
            # janela fechada no meio do caminho não pode derrubar o host
            handler = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)(lambda d, e: 0)
            x11.XSetErrorHandler(ctypes.cast(handler, ctypes.c_void_p))
            _xs = (x11, xext, x11.XOpenDisplay(None), handler)
        except OSError as e:
            log('Xext indisponível', e)
            _xs = False
    return _xs


def set_shape(wid, rect=None, radius=0):
    """Mostra só `rect` (x, y, w, h relativos à janela), com cantos arredondados.
    rect=None devolve a forma original (barra do Chrome visível)."""
    xs = _xshape()
    if not xs:
        return False
    x11, xext, d, _ = xs
    w_id = int(wid, 16)
    for kind in (0, 2):  # ShapeBounding, ShapeInput
        if rect is None:
            xext.XShapeCombineMask(d, w_id, kind, 0, 0, 0, 0)
            continue
        x, y, w, h = rect
        r = max(0, min(radius, w // 2, h // 2))
        rows = []
        for i in range(r):
            dy = r - i - 0.5
            inset = int(round(r - (r * r - dy * dy) ** 0.5))
            rows.append(_XRect(x + inset, y + i, w - 2 * inset, 1))
            rows.append(_XRect(x + inset, y + h - 1 - i, w - 2 * inset, 1))
        rows.append(_XRect(x, y + r, w, h - 2 * r))
        arr = (_XRect * len(rows))(*rows)
        xext.XShapeCombineRectangles(d, w_id, kind, 0, 0, arr, len(rows), 0, 0)
    x11.XSync(d, 0)
    return True


# ---------------------------------------------------------------- backends
# X11: o host mexe direto na janela (xdotool, xprop, X Shape).
# Wayland: só o GNOME Shell pode mover janelas de outros apps; a extensão
# gnome-extension/gplayer@lucasgoes.com exporta /com/gplayer/Shell no D-Bus e
# faz o trabalho. As coordenadas ali são lógicas (= px CSS do Chrome).
SHELL_UUID = 'gplayer@lucasgoes.com'
X11_TOOLS = ('xdotool', 'xprop', 'xwininfo', 'xrandr')


class X11Backend:
    name = 'x11'

    def monitors(self):
        return monitors()

    def workarea(self, mon):
        return workarea()

    def detect_dock(self, mon, strip_top, strip_h):
        return detect_dock(mon, strip_top, strip_h)

    def win_info(self, wid):
        return win_info(wid)

    def find_pip(self, geom):
        return find_pip(geom)

    def scale(self, geom):
        return geom.get('dpr', 1) or 1

    def set_type(self, wid, dock):
        set_type(wid, dock)

    def resize(self, info, w, h):
        run('xdotool', 'windowsize', info['id'], str(w), str(h))

    def move(self, info, x, y):
        run('xdotool', 'windowmove', info['id'], str(x), str(y))

    def unpin(self, wid):
        pass   # no X11 a janela tipo DOCK já não é empurrada pelo GNOME

    def set_shape(self, wid, rect=None, radius=0):
        return set_shape(wid, rect, radius)

    def status(self):
        return {'missing': [t for t in X11_TOOLS if not run('which', t).strip()]}


class ShellBackend:
    name = 'shell'

    def __init__(self):
        self.bus = None
        self.error = None
        self._env = (0, None)
        self._names = (0, [])
        try:
            from gi.repository import Gio, GLib
            self.Gio, self.GLib = Gio, GLib
            self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        except Exception as e:  # noqa: BLE001
            self.error = f'D-Bus indisponível: {e}'
            log(self.error)

    def call(self, op, **kw):
        if not self.bus:
            return None
        kw['op'] = op
        try:
            v = self.bus.call_sync('org.gnome.Shell', '/com/gplayer/Shell', 'com.gplayer.Shell', 'Call',
                                   self.GLib.Variant('(s)', (json.dumps(kw),)), self.GLib.VariantType('(s)'),
                                   self.Gio.DBusCallFlags.NONE, 2000, None)
            res = json.loads(v.unpack()[0])
        except Exception as e:  # noqa: BLE001
            self.error = str(e)
            return None
        if not res.get('ok'):
            log('shell', op, res.get('error'))
        return res

    def env(self):
        at, env = self._env
        if env is None or time.monotonic() - at > 0.3:
            res = self.call('env')
            env = res if res and res.get('ok') else None
            self._env = (time.monotonic(), env)
        return env

    def connector_names(self):
        """Nomes dos monitores (HDMI-1, eDP-1...) pelo DisplayConfig do Mutter."""
        at, names = self._names
        if names and time.monotonic() - at < 10:
            return names
        names = []
        try:
            v = self.bus.call_sync('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
                                   'org.gnome.Mutter.DisplayConfig', 'GetCurrentState', None, None,
                                   self.Gio.DBusCallFlags.NONE, 2000, None).unpack()
            for lm in v[2]:
                names.append({'x': lm[0], 'y': lm[1], 'names': [s[0] for s in lm[5]]})
        except Exception as e:  # noqa: BLE001
            log('DisplayConfig falhou', e)
        self._names = (time.monotonic(), names)
        return names

    def monitors(self):
        env = self.env()
        if not env:
            return []
        names = self.connector_names()
        mons = []
        for m in env['monitors']:
            n = next((c['names'][0] for c in names if c['x'] == m['x'] and c['y'] == m['y'] and c['names']), None)
            mons.append({'name': n or f"Monitor {m['index'] + 1}", 'primary': m['primary'], 'index': m['index'],
                         'w': m['w'], 'h': m['h'], 'x': m['x'], 'y': m['y']})
        return mons

    def workarea(self, mon):
        env = self.env()
        for m in (env or {}).get('monitors', []):
            if mon and m['index'] == mon.get('index'):
                return dict(zip('xywh', m['workarea']))
        return None

    def detect_dock(self, mon, strip_top, strip_h):
        env = self.env()
        for d in (env or {}).get('docks', []):
            cx, cy = d['x'] + d['w'] / 2, d['y'] + d['h'] / 2
            if not d['visible'] or d['w'] < 40 or d['h'] < 8:
                continue
            if mon['x'] <= cx < mon['x'] + mon['w'] and mon['y'] <= cy < mon['y'] + mon['h']:
                return {'x': d['x'], 'w': d['w'], 'y': d['y'], 'h': d['h'], 'detected': True}
        return None

    @staticmethod
    def _conv(w):
        bx, by, bw, bh = w['buffer']
        fx, fy, fw, fh = w['frame']
        # sombra/margem do buffer em volta da moldura: esq, dir, topo, base
        ext = (max(0, fx - bx), max(0, bx + bw - fx - fw), max(0, fy - by), max(0, by + bh - fy - fh))
        return {'id': w['id'], 'x': bx, 'y': by, 'w': bw, 'h': bh, 'ext': ext, 'name': w['title'],
                'cls': w['cls'], 'above': w['above'], 'dock': False, 'frame': w['frame']}

    def win_info(self, wid):
        res = self.call('win', id=wid)
        return self._conv(res['win']) if res and res.get('win') else None

    def find_pip(self, geom):
        res = self.call('windows')
        if not res:
            return None
        # No Wayland o Chrome não sabe a posição das janelas (screenX/Y = 0) e o PiP
        # leva o título da aba que o abriu; outerWidth/Height batem com o buffer.
        cands = []
        for w in res['windows']:
            info = self._conv(w)
            cls = info['cls'].lower()
            if cls and not any(k in cls for k in ('chrom', 'brave')):
                continue
            titled = 'GPlayer' in info['name'] or (geom.get('title') and info['name'] == geom['title'])
            score = abs(info['w'] - geom['ow']) + abs(info['h'] - geom['oh']) - (1000 if titled else 0)
            cands.append((score, info))
        cands.sort(key=lambda c: c[0])
        log('candidatos', [(s, i['id'], i['name'][:40], i['frame']) for s, i in cands], 'geom', geom)
        if cands and cands[0][0] <= -900:          # título certo e tamanho parecido
            return cands[0][1]
        exact = [i for s, i in cands if s <= 4]    # sem título: só se o tamanho bate e é único
        return exact[0] if len(exact) == 1 else None

    def scale(self, geom):
        return 1   # Wayland: o Shell trabalha em px lógicos, iguais aos px CSS do Chrome

    def set_type(self, wid, dock):
        # O PiP do Chrome no Wayland não fica "sempre visível" sozinho.
        self.call('set', id=wid, above=True, stick=bool(dock))

    def resize(self, info, w, h):
        # No Wayland o tamanho só muda quando o Chrome responde; espera por isso
        # para o recorte e a posição serem calculados com o tamanho novo.
        el, er, et, eb = info['ext']
        fx, fy, ow, oh = info['frame']
        want = (w - el - er, h - et - eb)
        self.call('set', id=info['id'], frame=[fx, fy, *want])
        deadline = time.monotonic() + 0.8
        while time.monotonic() < deadline:
            time.sleep(0.04)
            cur = self.win_info(info['id'])
            if not cur:
                return
            size = tuple(cur['frame'][2:])
            if size == want or (size != (ow, oh) and time.monotonic() > deadline - 0.6):
                return   # pronto (ou o Chrome impôs outro tamanho, p.ex. o mínimo)

    def move(self, info, x, y):
        el, er, et, eb = info['ext']
        fw, fh = info['frame'][2:]
        self.call('set', id=info['id'], frame=[x + el, y + et, fw, fh], pin=True)

    def unpin(self, wid):
        self.call('set', id=wid, pin=False)

    def set_shape(self, wid, rect=None, radius=0):
        res = self.call('set', id=wid, clip=list(rect) if rect else None)
        return bool(res and res.get('ok'))

    def status(self):
        res = self.call('ping')
        if res and res.get('ok'):
            return {'missing': [], 'shell': res.get('shell'), 'shellApi': res.get('api')}
        data = os.environ.get('XDG_DATA_HOME') or os.path.expanduser('~/.local/share')
        base = os.path.join(data, 'gnome-shell/extensions', SHELL_UUID)
        installed = os.path.isdir(base) or os.path.isdir('/usr/share/gnome-shell/extensions/' + SHELL_UUID)
        return {'missing': ['extensão do GNOME'], 'shellExt': 'inactive' if installed else 'absent',
                'shellError': self.error}


def pick_backend():
    forced = os.environ.get('GPLAYER_BACKEND')
    if forced in ('x11', 'shell'):
        return X11Backend() if forced == 'x11' else ShellBackend()
    session = os.environ.get('XDG_SESSION_TYPE', '')
    if session == 'wayland' or (not session and os.environ.get('WAYLAND_DISPLAY')):
        return ShellBackend()
    return X11Backend()


B = None   # backend escolhido em main()


# ---------------------------------------------------------------- posicionamento
class Tracker:
    def __init__(self):
        self.win = None
        self.frame = (0, 0)     # (largura, altura) da moldura do Chrome em px físicos
        self.dpr = 1
        self.ar = 16 / 9
        self.settings = {}
        self.last_target = None
        self.last_dock = None

    def attach(self, geom, settings):
        info = None
        for _ in range(12):  # a janela pode ainda não estar mapeada
            info = B.find_pip(geom)
            if info:
                break
            time.sleep(0.15)
        if not info:
            log('attach falhou: janela não encontrada', geom)
            return {'ok': False, 'error': 'janela do mini player não encontrada'}
        self.win = info['id']
        self.dpr = B.scale(geom)
        self.ar = geom.get('ar') or 16 / 9
        self.frame = (max(0, info['w'] - round(geom['iw'] * self.dpr)),
                      max(0, info['h'] - round(geom['ih'] * self.dpr)))
        self.settings = settings
        log('attach', info, 'frame', self.frame)
        return self.place(settings)

    def place(self, settings=None, quiet=False):
        if settings:
            self.settings = settings
        s = self.settings
        if not self.win:
            return {'ok': False, 'error': 'nenhum mini player aberto'}
        info = B.win_info(self.win)
        if not info:
            self.win = None
            restore_dock_input()
            return {'ok': False, 'error': 'a janela foi fechada'}

        preset = s.get('preset', 'dock-left')
        mons = B.monitors()
        cfg = dock_config()
        mon = pick_monitor(mons, cfg, s.get('monitor'))
        if not mon:
            return {'ok': False, 'error': 'nenhum monitor encontrado'}
        dg = dock_geometry(mon, cfg)
        self.last_dock = dg and dg['dock']

        style = s.get('style', 'auto')
        if style == 'auto':
            style = 'bar' if preset in STRIP_PRESETS else 'window'
        d = self.dpr
        fw, fh = self.frame
        gap = round(s.get('gap', 8) * d)
        margin = round(s.get('margin', 12) * d)
        off_y = round(s.get('offsetY', 0) * d)
        hide_bar = preset != 'free' and s.get('hideTitlebar', True)

        # Tamanho do conteúdo (o player em si) desejado
        if style == 'bar':
            ch = round(s['barHeight'] * d) if s.get('barHeight') else (dg['dock']['h'] if dg else round(64 * d))
            cw = round(s.get('barWidth', 380) * d)
            if s.get('controls') == 'video':      # só o vídeo: a janela fica na proporção dele
                cw = round(ch * self.ar)
            elif s.get('showTitle') is False:      # sem título: vídeo + controles, sem sobra
                ctl = {'all': 176, 'play': 44, 'none': 0}.get(s.get('controls', 'all'), 176)
                cw = min(cw, round(ch * self.ar) + round((16 + 10 + 8 + 22 + ctl) * d))
        else:
            cw = round(s.get('windowWidth', 480) * d)
            ch = round(cw / self.ar)

        mx0, my0, mx1, my1 = mon['x'], mon['y'], mon['x'] + mon['w'], mon['y'] + mon['h']
        wa = B.workarea(mon) or {'x': mx0, 'y': my0, 'w': mon['w'], 'h': mon['h']}
        ax0, ay0 = max(mx0, wa['x']), max(my0, wa['y'])
        ax1, ay1 = min(mx1, wa['x'] + wa['w']), min(my1, wa['y'] + wa['h'])
        strip = preset in STRIP_PRESETS and dg is not None
        dock = dg['dock'] if dg else None
        # Medição falhou (algo cobrindo a faixa, animação...): usa a última medição boa
        # em vez da estimativa, que costuma ser bem maior que a dock real.
        if dock and dock.get('detected'):
            self.good_dock = dock
        elif dock and getattr(self, 'good_dock', None):
            dock = self.good_dock

        # Ao lado da dock: encolhe a largura se não couber no espaço livre.
        if strip and preset == 'dock-left':
            cw = min(cw, max(dock['x'] - gap - (mx0 + margin), 100))
        elif strip and preset == 'dock-right':
            cw = min(cw, max(mx1 - margin - (dock['x'] + dock['w'] + gap), 100))

        B.set_type(self.win, strip or hide_bar)
        if abs(info['w'] - (cw + fw)) > 2 or abs(info['h'] - (ch + fh)) > 2:
            B.resize(info, cw + fw, ch + fh)
            time.sleep(0.12)
            info = B.win_info(self.win) or info
        W, H = info['w'], info['h']          # tamanho real (o Chrome impõe mínimos)
        cw, ch = W - fw, H - fh

        # Onde o conteúdo fica dentro da janela X (descontando sombra e barra do Chrome)
        el, er, et, eb = info['ext']
        ox = el + max(0, fw - el - er) // 2
        oy = H - eb - ch
        bar_rect = (el, et, W - el - er, H - et - eb)   # parte visível com a barra do Chrome

        cx = cy = None
        if strip:
            cy = dock['y'] + dock['h'] - ch + off_y        # base alinhada com a da dock
            cx = {'dock-left': dock['x'] - gap - cw,
                  'dock-right': dock['x'] + dock['w'] + gap,
                  'strip-left': mx0 + margin}.get(preset, mx1 - margin - cw)
        elif preset != 'free':
            vis_top = 0 if hide_bar else oy - et          # altura da barra do Chrome, se aparecer
            left = preset in ('top-left', 'bottom-left', 'dock-left', 'strip-left')
            top = preset in ('top-left', 'top-right')
            cx = ax0 + margin if left else ax1 - margin - cw
            cy = ay0 + margin + vis_top if top else ay1 - margin - ch + off_y

        if hide_bar:
            B.set_shape(self.win, (ox, oy, cw, ch), round(10 * d))
        else:
            B.set_shape(self.win, None)
        self.shape = (ox, oy, cw, ch) if hide_bar else None
        self.size = (W, H)

        if cx is not None:
            cx = max(mx0, min(cx, mx1 - cw))
            cy = max(my0, min(cy, my1 - ch))
            x, y = cx - ox, cy - oy
            # no Wayland, mover de novo também renova a "trava" da posição (ver ShellBackend)
            if B.name == 'shell' or abs(info['x'] - x) > 1 or abs(info['y'] - y) > 1:
                B.move(info, x, y)
                time.sleep(0.1)
        else:
            B.unpin(self.win)
        if hide_bar:   # o Chrome refaz a forma da janela depois de redimensionar
            time.sleep(0.25)
            B.set_shape(self.win, self.shape, round(10 * d))
        # Libera os cliques do player na faixa da dock (ver free_dock_input).
        if strip and cx is not None and cfg['position'] == 'BOTTOM':
            center = mx0 + mon['w'] / 2
            dist = (center - (cx + cw)) if cx + cw <= center else (cx - center)
            need = 2 * (dist - 2) / mon['w']
            floor = (dock['w'] + 4) / mon['w'] if dock.get('detected') else 0   # nunca menor que a dock visível
            free_dock_input(max(need, floor))
        else:
            restore_dock_input()

        final = B.win_info(self.win) or info
        self.last_target = (preset, style)
        res = {'ok': True, 'win': self.win, 'preset': preset, 'style': style, 'hideTitlebar': hide_bar,
               'rect': {k: final[k] for k in 'xywh'}, 'content': [final['x'] + ox, final['y'] + oy, cw, ch],
               'ext': final['ext'], 'dock': self.last_dock}
        if not quiet:
            log('place', res)
        return res

    def follow(self):
        """Reposiciona se a dock mudou de tamanho (apps abertos/fechados)."""
        if not self.win:
            return
        info = B.win_info(self.win)
        if not info:
            # A janela sumiu sem "untrack" (aba recarregada/fechada, navegação...):
            # avisa a extensão para liberar a conexão e esquecer o mini player.
            gone, self.win = self.win, None
            log('janela fechada', gone)
            restore_dock_input()
            send_msg({'event': 'gone', 'win': gone})
            return
        if (info['w'], info['h']) != getattr(self, 'size', None):
            self.place(quiet=True)          # o Chrome mexeu no tamanho: refaz tudo
            return
        if getattr(self, 'shape', None):
            B.set_shape(self.win, self.shape, round(10 * self.dpr))
        if not self.settings.get('follow', True) or self.settings.get('preset') not in STRIP_PRESETS:
            return
        now = time.monotonic()
        if now - getattr(self, 'env_at', -99) > 10:
            self.env_at = now
            self.cfg = dock_config()
            self.mon = pick_monitor(B.monitors(), self.cfg, self.settings.get('monitor'))
        cfg, mon = self.cfg, self.mon
        dg = mon and dock_geometry(mon, cfg)
        if not dg or not dg['dock'].get('detected'):
            return
        old = self.last_dock or {}
        if abs(dg['dock']['x'] - old.get('x', -999)) > 2 or abs(dg['dock']['w'] - old.get('w', -999)) > 2:
            # confirma com uma segunda leitura antes de mover (evita animações)
            time.sleep(0.4)
            dg2 = dock_geometry(mon, cfg)
            if dg2 and abs(dg2['dock']['x'] - dg['dock']['x']) <= 2:
                self.place(quiet=True)


def info_cmd():
    cfg = dock_config()
    mons = B.monitors()
    mon = pick_monitor(mons, cfg, 'auto')
    dg = dock_geometry(mon, cfg) if mon else None
    return {'ok': True, 'session': os.environ.get('XDG_SESSION_TYPE', ''), 'backend': B.name, 'dockConfig': cfg,
            'monitors': mons, 'dockMonitor': mon and mon['name'], 'dock': dg, **B.status(), 'version': 2}


def main():
    global B
    B = pick_backend()
    log('backend', B.name, 'sessão', os.environ.get('XDG_SESSION_TYPE', '?'))
    restore_dock_input()   # se uma execução anterior caiu com a dock reduzida
    # o Chrome pode encerrar o host com SIGTERM: sai pelo finally e restaura a dock
    def bye(sig, _frame):
        log('encerrado pelo sinal', sig)
        sys.exit(0)
    signal.signal(signal.SIGTERM, bye)
    signal.signal(signal.SIGHUP, bye)
    try:
        loop()
        log('o Chrome fechou a conexão: saindo')
    except SystemExit:
        raise
    except BaseException:  # noqa: BLE001
        import traceback
        log('host caiu:', traceback.format_exc())
        raise
    finally:
        restore_dock_input()


def loop():
    tracker = Tracker()
    while True:
        msg = read_msg(FOLLOW_INTERVAL if tracker.win else None)
        if msg is None:
            break
        if msg == 'timeout':
            try:
                tracker.follow()
            except Exception as e:  # noqa: BLE001
                log('follow erro', e)
            continue
        cmd = msg.get('cmd')
        try:
            if cmd == 'info':
                res = info_cmd()
            elif cmd == 'track':
                res = tracker.attach(msg['geom'], msg.get('settings', {}))
            elif cmd == 'place':
                if msg.get('ar'):
                    tracker.ar = float(msg['ar'])
                res = tracker.place(msg.get('settings'))
            elif cmd == 'untrack':
                log('untrack', tracker.win)
                tracker.win = None
                restore_dock_input()
                res = {'ok': True}
            else:
                res = {'ok': False, 'error': f'comando desconhecido: {cmd}'}
        except Exception as e:  # noqa: BLE001
            log('erro', cmd, repr(e))
            res = {'ok': False, 'error': repr(e)}
        res['id'] = msg.get('id')
        send_msg(res)


if __name__ == '__main__':
    main()
