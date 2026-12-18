// GPlayer — ponte entre o host nativo do GPlayer e o GNOME Shell (Wayland).
//
// No Wayland só o compositor (o próprio GNOME Shell) pode mover janelas de outros
// apps. Esta extensão não faz nada sozinha: ela exporta no barramento de sessão
// um objeto D-Bus (/com/gplayer/Shell, interface com.gplayer.Shell) que o host
// chama para achar a janela do mini player, movê-la, deixá-la acima das outras,
// recortar a barra de título do Chrome e ler a posição da dock.
//
// Protocolo: Call(s pedido) -> s resposta, os dois em JSON.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const IFACE = `<node>
  <interface name="com.gplayer.Shell">
    <method name="Call">
      <arg type="s" direction="in" name="request"/>
      <arg type="s" direction="out" name="reply"/>
    </method>
  </interface>
</node>`;

const API_VERSION = 1;
const NOCULL = 'gplayer-nocull';

// Efeito vazio (não desenha nada, sem passe extra). O GNOME deixa de desenhar o
// que está atrás de janelas opacas ("culling") e não leva o recorte em conta: a
// área da barra escondida ficaria com lixo de quadros antigos. Para atores com
// efeito o GNOME não faz esse corte, então o fundo atrás da barra é desenhado.
const NoCullEffect = GObject.registerClass({GTypeName: 'GPlayerNoCullEffect'},
    class NoCullEffect extends Clutter.Effect {});

function rect(r) {
    return [r.x, r.y, r.width, r.height];
}

function findActors(root, test, depth = 0, out = []) {
    if (depth > 8)
        return out;
    for (const c of root.get_children()) {
        if (test(c))
            out.push(c);
        else
            findActors(c, test, depth + 1, out);
    }
    return out;
}

export default class GPlayerExtension extends Extension {
    enable() {
        this._clipped = new Map();   // id da janela -> {actor, destroyId}
        this._pins = new Map();      // id da janela -> {w, x, y, ids, idle}
        this._dbus = Gio.DBusExportedObject.wrapJSObject(IFACE, this);
        this._dbus.export(Gio.DBus.session, '/com/gplayer/Shell');
    }

    disable() {
        this._dbus?.unexport();
        this._dbus = null;
        for (const id of [...this._clipped.keys()])
            this._unclip(id);
        for (const id of [...this._pins.keys()])
            this._unpin(id);
        this._clipped = null;
        this._pins = null;
    }

    Call(request) {
        let reply;
        try {
            reply = this._handle(JSON.parse(request));
        } catch (e) {
            reply = {ok: false, error: String(e)};
        }
        return JSON.stringify(reply);
    }

    _handle(req) {
        switch (req.op) {
        case 'ping':
            return {ok: true, api: API_VERSION, shell: Config.PACKAGE_VERSION};
        case 'env':
            return {ok: true, ...this._env()};
        case 'windows':
            return {ok: true, windows: this._windows().map(w => this._info(w))};
        case 'win': {
            const w = this._window(req.id);
            return {ok: true, win: w ? this._info(w) : null};
        }
        case 'set':
            return this._set(req);
        case 'pick':   // diagnóstico: que janela recebe o clique neste ponto?
            return {ok: true, ...this._pick(req.x, req.y)};
        default:
            return {ok: false, error: `op desconhecida: ${req.op}`};
        }
    }

    // ------------------------------------------------------------ ambiente
    _env() {
        const lm = Main.layoutManager;
        const ws = global.workspace_manager.get_active_workspace();
        const monitors = lm.monitors.map(m => ({
            index: m.index, x: m.x, y: m.y, w: m.width, h: m.height,
            primary: m.index === lm.primaryIndex,
            workarea: rect(ws.get_work_area_for_monitor(m.index)),
        }));
        return {monitors, docks: this._docks()};
    }

    // Retângulo visível de cada Ubuntu Dock / Dash to Dock (o fundo arredondado).
    _docks() {
        const containers = findActors(Main.layoutManager.uiGroup,
            a => a.get_name?.() === 'dashtodockContainer');
        const out = [];
        for (const c of containers) {
            const [bg] = findActors(c, a => a instanceof St.Widget &&
                a.has_style_class_name?.('dash-background'));
            const target = bg ?? c;
            const [x, y] = target.get_transformed_position();
            const [w, h] = target.get_transformed_size();
            const [cx, cy] = c.get_transformed_position();
            const [cw, ch] = c.get_transformed_size();
            out.push({
                x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h),
                container: [Math.round(cx), Math.round(cy), Math.round(cw), Math.round(ch)],
                visible: c.visible && c.mapped && target.mapped, background: !!bg,
            });
        }
        return out;
    }

    // ------------------------------------------------------------ janelas
    _windows() {
        return global.get_window_actors().map(a => a.get_meta_window()).filter(w => w);
    }

    _window(id) {
        return this._windows().find(w => String(w.get_id()) === String(id)) ?? null;
    }

    _pick(x, y) {
        let a = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        const actor = a ? `${a.constructor.name}` : null;
        while (a && !a.get_meta_window)
            a = a.get_parent();
        const w = a?.get_meta_window?.();
        return {actor, win: w ? String(w.get_id()) : null, title: w?.get_title() ?? null};
    }

    _info(w) {
        return {
            id: String(w.get_id()),
            title: w.get_title() ?? '',
            cls: w.get_wm_class() ?? '',
            above: w.is_above(),
            sticky: w.is_on_all_workspaces(),
            minimized: w.minimized,
            frame: rect(w.get_frame_rect()),
            buffer: rect(w.get_buffer_rect()),
            monitor: w.get_monitor(),
            clipped: this._clipped.has(String(w.get_id())),
            pinned: this._pins.has(String(w.get_id())),
        };
    }

    _set(req) {
        const w = this._window(req.id);
        if (!w)
            return {ok: false, error: 'janela não encontrada'};
        // Só mexe em janelas de navegador (o mini player é um PiP do Chrome).
        if (!/chrom|brave/i.test(w.get_wm_class() ?? ''))
            return {ok: false, error: 'só janelas do navegador'};
        if (req.above === true && !w.is_above())
            w.make_above();
        else if (req.above === false && w.is_above())
            w.unmake_above();
        if (req.stick === true && !w.is_on_all_workspaces())
            w.stick();
        else if (req.stick === false && w.is_on_all_workspaces())
            w.unstick();
        if (req.frame) {
            const [x, y, width, height] = req.frame.map(Math.round);
            // user_op = true: o GNOME não empurra a janela para fora da faixa
            // reservada pela dock (como faz com movimentos de programas).
            w.move_resize_frame(true, x, y, width, height);
            if (req.pin === true)
                this._pin(w, x, y);
        }
        if (req.pin === false) {
            this._unpin(String(w.get_id()));
            this._fit(w);
        }
        if (req.clip !== undefined) {
            if (req.clip)
                this._clip(w, req.clip);
            else
                this._unclip(String(w.get_id()));
        }
        return {ok: true, win: this._info(w)};
    }

    // Mantém a janela onde o host a pôs. Quando a área de trabalho muda (a dock
    // muda de tamanho, um monitor entra...) o GNOME reaplica as restrições e
    // empurra a janela para fora da faixa da dock; aqui ela volta na hora.
    _pin(w, x, y) {
        const id = String(w.get_id());
        const p = this._pins.get(id);
        if (p) {
            Object.assign(p, {x, y, tries: 0});
            return;
        }
        const pin = {w, x, y, tries: 0, idle: 0};
        pin.ids = [
            w.connect('position-changed', () => this._repin(id)),
            w.connect('unmanaged', () => this._unpin(id)),
        ];
        this._pins.set(id, pin);
    }

    _repin(id) {
        const p = this._pins?.get(id);
        if (!p || p.idle)
            return;
        p.idle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            p.idle = 0;
            const f = p.w.get_frame_rect();
            if (f.x === p.x && f.y === p.y) {
                p.tries = 0;
                return GLib.SOURCE_REMOVE;
            }
            // Se o GNOME insistir (posição impossível), aceita a dele: sem loop.
            if (++p.tries > 3) {
                Object.assign(p, {x: f.x, y: f.y, tries: 0});
                return GLib.SOURCE_REMOVE;
            }
            p.w.move_frame(true, p.x, p.y);
            return GLib.SOURCE_REMOVE;
        });
    }

    // Ao soltar (modo "livre"), traz de volta para a área de janelas se a janela
    // ficou para fora (por exemplo, saindo da faixa da dock).
    _fit(w) {
        const f = w.get_frame_rect();
        const ws = global.workspace_manager.get_active_workspace();
        const wa = ws.get_work_area_for_monitor(w.get_monitor());
        const x = Math.max(wa.x, Math.min(f.x, wa.x + wa.width - f.width));
        const y = Math.max(wa.y, Math.min(f.y, wa.y + wa.height - f.height));
        if (x !== f.x || y !== f.y)
            w.move_frame(true, x, y);
    }

    _unpin(id) {
        const p = this._pins?.get(id);
        if (!p)
            return;
        this._pins.delete(id);
        if (p.idle)
            GLib.source_remove(p.idle);
        for (const sig of p.ids) {
            try {
                p.w.disconnect(sig);
            } catch {
                // a janela já foi embora
            }
        }
    }

    // Recorta a janela (coordenadas relativas ao buffer, que é onde o ator começa).
    // Esconde a barra de título do Chrome e também deixa de receber cliques ali.
    _clip(w, [x, y, width, height]) {
        const id = String(w.get_id());
        const actor = w.get_compositor_private();
        if (!actor)
            return;
        actor.set_clip(x, y, width, height);
        if (!actor.get_effect(NOCULL))
            actor.add_effect_with_name(NOCULL, new NoCullEffect());
        if (!this._clipped.has(id)) {
            const destroyId = actor.connect('destroy', () => this._clipped?.delete(id));
            this._clipped.set(id, {actor, destroyId});
        }
    }

    _unclip(id) {
        const c = this._clipped?.get(id);
        if (!c)
            return;
        this._clipped.delete(id);
        try {
            c.actor.disconnect(c.destroyId);
            c.actor.remove_clip();
            c.actor.remove_effect_by_name(NOCULL);
        } catch {
            // o ator já foi destruído
        }
    }
}
