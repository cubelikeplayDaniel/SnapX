import test from 'node:test';
import assert from 'node:assert/strict';
import VirtualMachine from 'scratch-vm';
import JSZip from 'jszip';
import {exportSb3, writeSb3} from '../src/lib/snapx/safe-sb3-write.js';

const exportProject = async () => exportSb3(new VirtualMachine());

test('project.json preserves a surrogate pair across a ZIP chunk boundary', async () => {
    const vm = new VirtualMachine();
    const json = JSON.stringify({value: 'x'.repeat(16383 - '{"value":"'.length) + '\u{1D1AA}'});
    vm.toJSON = () => json;
    const blob = await exportSb3(vm);
    assert.equal(blob.type, 'application/x.scratch.sb3');
    for (const data of [await blob.arrayBuffer(), await exportSb3(vm, 'arraybuffer')]) {
        const zip = await JSZip.loadAsync(data);
        assert.equal(await zip.file('project.json').async('string'), json);
    }
});

test('empty and truncated SB3 exports never open the destination', async () => {
    const blob = await exportProject();
    let opened = false;
    const handle = {createWritable: () => { opened = true; }};
    for (const bad of [new Blob([]), blob.slice(0, -1)]) {
        await assert.rejects(writeSb3(handle, bad), /SB3 export/);
    }
    assert.equal(opened, false);
});

test('commit only on success, abort failed writes and closes', async () => {
    const blob = await exportProject();
    for (const failure of ['write', 'close', null]) {
        const calls = [];
        const step = name => {
            calls.push(name);
            if (failure === name) throw new Error(name);
        };
        const handle = {createWritable: async () => ({
            write: data => { assert.equal(data, blob); step('write'); },
            close: () => step('close'),
            abort: () => step('abort')
        })};
        if (failure) {
            await assert.rejects(writeSb3(handle, blob), new RegExp(failure));
            assert.deepEqual(calls, failure === 'write' ? ['write', 'abort'] : ['write', 'close', 'abort']);
        } else {
            await writeSb3(handle, blob);
            assert.deepEqual(calls, ['write', 'close']);
        }
    }
});
