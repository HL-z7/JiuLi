const segment = {
    custom(type, data) {
        return { type, ...data };
    },
    raw(data) {
        return { type: 'raw', data };
    },
    button(...data) {
        return { type: 'button', data };
    },
    markdown(data) {
        return { type: 'markdown', data };
    },
    image(file, name) {
        return { type: 'image', file, name };
    },
    at(qq, name) {
        return { type: 'at', qq, name };
    },
    record(file, name) {
        return { type: 'record', file, name };
    },
    video(file, name) {
        return { type: 'video', file, name };
    },
    face(id) {
        return { type: 'face', id };
    },
    file(file, name) {
        return { type: 'file', file, name };
    },
    reply(id, text, qq, time, seq) {
        return { type: 'reply', id, text, qq, time, seq };
    },
};
/** 补齐 icqq 专有元素，仅在 ICQQ-Plugin 存在时生效 */
async function extendFromIcqq() {
    try {
        const spec = `file://${process.cwd()}/plugins/ICQQ-Plugin/node_modules/icqq/lib/message/elements.js`;
        const mod = await import(spec);
        const { deprecate } = await import('node:util');
        for (const i in mod.segment)
            if (!segment[i])
                segment[i] = deprecate(mod.segment[i], `segment.${i} 仅在 icqq 上可用`);
    }
    catch {
        /* ICQQ-Plugin 不存在时忽略 */
    }
}
let extended = false;
/** 异步补齐 icqq 元素，启动时调用一次 */
export async function extendSegment() {
    if (extended)
        return segment;
    extended = true;
    await extendFromIcqq();
    return segment;
}
/** 取全局 segment（兼容层注入的优先）或内核实现 */
export function getSegment() {
    return globalThis.segment || segment;
}
/**
 * 取全局 segment，并把内核实现里它缺的元素补回去
 *
 * 插件常直接写 `globalThis.segment = (await import('icqq')).segment`，
 * 而 icqq/oicq 的 segment 没有 reply（引用回复需要它），框架的 e.reply(msg, true)
 * 就会抛 `segment.reply is not a function`。调用方在拼消息前用这个取，补不了就退回内核实现。
 */
export function ensureGlobalSegment() {
    const g = globalThis;
    const target = g.segment;
    if (!target || target === segment)
        return segment;
    for (const key of Object.keys(segment)) {
        const value = segment[key];
        if (typeof value !== 'function' || typeof target[key] === 'function')
            continue;
        try {
            target[key] = value;
        }
        catch {
            return segment;
        }
    }
    return target;
}
export default segment;
