// Run with node test/check-source-rebuild.mjs <project.sb3> ... . Never writes to the input.
import fs from 'node:fs';
import VM from 'scratch-vm';
import {SnapXAstBridge as bridge} from '../src/lib/snapx/snapx-ast-bridge.js';

function unreachable(vm) {
    return vm.runtime.targets.flatMap(target => {
        const blocks = target.blocks._blocks;
        const pending = target.blocks.getScripts().slice();
        const seen = new Set();
        while (pending.length) {
            const id = pending.pop();
            if (seen.has(id) || !blocks[id]) continue;
            seen.add(id);
            pending.push(blocks[id].next);
            for (const input of Object.values(blocks[id].inputs)) pending.push(input.block, input.shadow);
        }
        const detached = Object.values(blocks).filter(b => !seen.has(b.id));
        if (!detached.length) return [];
        return [{target: target.getName(), count: detached.length,
            prototypes: detached.filter(b => b.opcode === 'procedures_prototype').length,
            calls: detached.filter(b => b.opcode === 'procedures_call').length}];
    });
}

function scripts(vm, normalizeNumbers, classify = false) {
    return vm.runtime.targets.flatMap(target => {
        const blocks = target.blocks._blocks;
        function walk(id) {
            const block = blocks[id];
            if (!block) return null;
            const {opcode, mutation} = block;
            let {fields, inputs} = block;
            const args = JSON.parse(mutation?.argumentids || '[]');
            // 仅用于分类；严格对照仍包含旧字段和已废弃的参数槽。
            if (classify && ['pen_setPenColorParamTo', 'pen_changePenColorParamBy'].includes(opcode)) {
                const slot = inputs.COLOR_PARAM;
                const menu = blocks[slot?.block];
                if (!fields.colorParam && menu?.opcode === 'pen_menu_colorParam' && menu.shadow &&
                    slot.block === slot.shadow && !menu.next && !Object.keys(menu.inputs).length &&
                    menu.fields.colorParam && Object.keys(menu.fields).length === 1) {
                    fields = {...fields, colorParam: menu.fields.colorParam};
                    inputs = {...inputs};
                    delete inputs.COLOR_PARAM;
                }
            }
            if (classify && opcode === 'looks_switchcostumeto') {
                const slot = inputs.COSTUME;
                const menu = blocks[slot?.block];
                if (!fields.COSTUME && menu?.opcode === 'looks_costume' && menu.shadow &&
                    slot.block === slot.shadow && !menu.next && !Object.keys(menu.inputs).length &&
                    menu.fields.COSTUME && Object.keys(menu.fields).length === 1) {
                    fields = {...fields, COSTUME: menu.fields.COSTUME};
                    inputs = {...inputs};
                    delete inputs.COSTUME;
                }
            }
            if (classify && ['event_broadcast', 'event_broadcastandwait'].includes(opcode)) {
                const menu = blocks[inputs.BROADCAST_INPUT?.block];
                const literal = menu?.opcode === 'event_broadcast_menu' ? menu.fields.BROADCAST_OPTION :
                    (!inputs.BROADCAST_INPUT && fields.BROADCAST_OPTION);
                if (literal && Object.keys(inputs).length <= 1 && Object.keys(fields).length <= 1) {
                    return [opcode, literal.value, walk(block.next)];
                }
            }
            const procedure = opcode === 'procedures_call' || opcode === 'procedures_prototype';
            const children = Object.keys(inputs).filter(name =>
                !(classify && procedure && !args.includes(name) && inputs[name].block === null)
            ).map(name => [
                args.includes(name) ? args.indexOf(name) : name, walk(inputs[name].block)
            ]).sort(([a], [b]) => String(a).localeCompare(String(b)));
            const kind = normalizeNumbers && fields.NUM && opcode.startsWith('math_') ? 'math_number' : opcode;
            return [kind, Object.keys(fields).sort().map(k => [k, fields[k].value]), children,
                mutation?.proccode, String(mutation?.warp), walk(block.next)];
        }
        return target.blocks.getScripts().filter(id => !blocks[id].shadow)
            .map(id => JSON.stringify([target.getName(), walk(id)]));
    });
}

function compare(original, rebuilt, normalizeNumbers, classify = false) {
    const remaining = scripts(rebuilt, normalizeNumbers, classify);
    const lost = scripts(original, normalizeNumbers, classify).filter(script => {
        const index = remaining.indexOf(script);
        if (index < 0) return true;
        remaining.splice(index, 1);
        return false;
    });
    const [a = ''] = lost.sort();
    const [b = ''] = remaining.sort();
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return [lost.length, remaining.length, ...[a, b].map(x => x.slice(Math.max(0, i - 12), i + 43))];
}

if (process.argv.length < 3) throw new Error('Expected at least one input .sb3 file');
for (const file of process.argv.slice(2)) {
    const original = new VM();
    const rebuilt = new VM();
    try {
        await original.loadProject(fs.readFileSync(file));
        await bridge.applyDslToProject(rebuilt, bridge.projectToDsl(original));
        const exact = compare(original, rebuilt, false);
        const normalized = compare(original, rebuilt, true);
        if (exact[0] || exact[1]) {
            console.log('RESIDUAL', JSON.stringify([file.split('/').pop(), ...compare(original, rebuilt, false, true)]));
        }
        const before = unreachable(original);
        const after = unreachable(rebuilt);
        if (before.length || after.length) {
            console.log('DETACHED', JSON.stringify({file, before, after}));
            if (JSON.stringify(before) !== JSON.stringify(after)) process.exitCode = 1;
        }
        console.log('REBUILD', JSON.stringify([file.split('/').pop(), exact[0], ...normalized]));
        if (exact[0] || exact[1]) process.exitCode = 1;
    } finally {
        original.quit();
        rebuilt.quit();
    }
}
