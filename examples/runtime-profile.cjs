// Read-only sampling of the project's own frame counter. No VM hooks.
function startProfile(frame, time) {
    const samples = [];
    let lastFrame = frame;
    let lastTime = time;
    return {
        observe(next, now, context) {
            if (next === lastFrame) return;
            if (next < lastFrame || now < lastTime) throw new Error('采样期间计数器被重置');
            samples.push({ms: now - lastTime, frames: next - lastFrame, frame: next, ...context});
            lastFrame = next;
            lastTime = now;
        },
        report() {
            if (!samples.length) throw new Error('没有观测到逻辑帧');
            const single = samples.filter(s => s.frames === 1).map(s => s.ms).sort((a,b) => a-b);
            const percentile = p => single.length ? single[Math.ceil(single.length*p)-1] : null;
            return {elapsedMs: lastTime-time, frames: lastFrame-frame,
                fps: (lastFrame-frame)*1000/(lastTime-time), singleFrames: single.length,
                multiFrameSamples: samples.length-single.length, p50Ms: percentile(.5), p95Ms: percentile(.95),
                longest: samples.reduce((a,b)=>a.ms>b.ms?a:b),
                stalls: samples.filter(s=>s.ms>=80)};
        }
    };
}

module.exports = {startProfile};
