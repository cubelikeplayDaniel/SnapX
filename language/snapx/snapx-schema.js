/**
 * SnapX 最小槽位 Schema（阶段 1 纵向贯通内核）
 * 先验证 5 个最具代表性的 Scratch 命令（封闭枚举、控制流 mutation、混合目标、
 * 同名事件/Reporter、多参数列表替换），供 Parser / Diagnostics / Completion 共用。
 */

import {SNAPX_MENUS} from './snapx-menus.js';

export const SNAPX_SLOT_KINDS = Object.freeze([
    'enum',       // 封闭静态菜单（fields.*）
    'mixedTarget',// 保留特殊目标(.鼠标指针等) + 角色名 + 运行时表达式
    'key',        // 保留按键(.空格/.上箭头等) + 单字符键 + 运行时表达式
    'symbol',     // 变量/列表/广播等工程符号引用
    'expression', // 普通值或布尔表达式
    'color'       // 颜色值
]);

export const SNAPX_CORE_SCHEMA = Object.freeze([
    {
        id: 'looks.setEffect',
        kind: 'statement',
        category: 'looks',
        canonical: {name: '设置特效', args: ['effect', 'value']},
        aliases: ['设置特效'],
        native: {opcode: 'looks_seteffectto'},
        slots: {
            effect: {kind: 'enum', menu: 'graphicEffect', storage: {kind: 'field', name: 'EFFECT'}},
            value: {kind: 'expression', expected: 'number', storage: {kind: 'input', name: 'VALUE', defaultShadow: 'math_number'}}
        }
    },
    {
        id: 'control.stop',
        kind: 'statement',
        category: 'control',
        canonical: {name: '停止', args: ['option']},
        aliases: ['停止'],
        native: {opcode: 'control_stop', adapter: 'stop'},
        slots: {
            option: {kind: 'enum', menu: 'stopOption', storage: {kind: 'field', name: 'STOP_OPTION'}}
        }
    },
    {
        id: 'sensing.keyPressed',
        kind: 'expression',
        category: 'sensing',
        canonical: {name: '按下键', args: ['key']},
        aliases: ['按下键', '按键按下'],
        native: {opcode: 'sensing_keypressed', adapter: 'keyMenu'},
        slots: {
            key: {kind: 'key', menu: 'keyOption', storage: {kind: 'menuInput', name: 'KEY_OPTION', menuOpcode: 'sensing_keyoptions'}}
        }
    },
    {
        id: 'motion.goto',
        kind: 'statement',
        category: 'motion',
        canonical: {name: '移到', args: ['target']},
        aliases: ['移到', '移动到'],
        native: {opcode: 'motion_goto', adapter: 'gotoTarget'},
        slots: {
            target: {kind: 'mixedTarget', menu: 'gotoTarget', storage: {kind: 'menuInput', name: 'TO', menuOpcode: 'motion_goto_menu'}}
        }
    },
    {
        id: 'list.replace',
        kind: 'statement',
        category: 'data',
        canonical: {form: 'indexedAssignment', receiver: 'list', index: 'index', value: 'item'},
        legacy: [{name: '替换列表项', args: ['index', 'list', 'item']}],
        native: {opcode: 'data_replaceitemoflist', adapter: 'replaceListItem'},
        slots: {
            list: {kind: 'symbol', symbolKind: 'list', storage: {kind: 'field', name: 'LIST'}},
            index: {kind: 'expression', expected: 'listIndex', storage: {kind: 'input', name: 'INDEX'}},
            item: {kind: 'expression', expected: 'value', storage: {kind: 'input', name: 'ITEM'}}
        }
    }
]);

export function getCommandSchemaByName(name) {
    return SNAPX_CORE_SCHEMA.find(cmd =>
        cmd.canonical?.name === name ||
        (cmd.aliases && cmd.aliases.includes(name)) ||
        (cmd.legacy && cmd.legacy.some(l => l.name === name))
    ) || null;
}

export function getSlotMenu(commandId, slotName) {
    const cmd = SNAPX_CORE_SCHEMA.find(c => c.id === commandId);
    const slot = cmd?.slots?.[slotName];
    if (!slot?.menu) return null;
    return SNAPX_MENUS[slot.menu] || null;
}
