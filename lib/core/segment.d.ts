/** 消息元素工厂 segment；lib/modules/oicq 指向本实现，旧插件从 'oicq' 包名导入 */
export interface SegmentFactory {
    [key: string]: (...args: any[]) => any;
}
declare const segment: SegmentFactory;
/** 异步补齐 icqq 元素，启动时调用一次 */
export declare function extendSegment(): Promise<SegmentFactory>;
/** 取全局 segment（兼容层注入的优先）或内核实现 */
export declare function getSegment(): SegmentFactory;
/**
 * 取全局 segment，并把内核实现里它缺的元素补回去
 *
 * 插件常直接写 `globalThis.segment = (await import('icqq')).segment`，
 * 而 icqq/oicq 的 segment 没有 reply（引用回复需要它），框架的 e.reply(msg, true)
 * 就会抛 `segment.reply is not a function`。调用方在拼消息前用这个取，补不了就退回内核实现。
 */
export declare function ensureGlobalSegment(): SegmentFactory;
export default segment;
