import cfg from './config/index.js';
import { isBadgeLogStyle } from './log.js';
import util from './util.js';
class Metrics {
    constructor() {
        this.map = new Map();
        this.warned = new Map();
    }
    /**
     * scene：这次执行的触发场景（群/用户），带上才能看出是「谁」把它跑慢的。
     * 返回超过阈值时的慢插件阈值（只在允许告警的 60 秒窗口内返回一次），
     * 徽章风格下由调用方打成「过慢」徽章日志；默认风格仍在这里打原来的慢插件 warn。
     */
    record(entry, ms, scene = '') {
        if (cfg.getPerf().metrics === false)
            return 0;
        const key = entry.key;
        let metric = this.map.get(key);
        if (!metric) {
            metric = { name: entry.name, key, count: 0, total: 0, max: 0, last: 0, lastAt: 0 };
            this.map.set(key, metric);
        }
        metric.name = entry.name;
        metric.count++;
        metric.total += ms;
        metric.last = ms;
        metric.lastAt = Date.now();
        if (ms > metric.max)
            metric.max = ms;
        const threshold = Number(cfg.getPerf().slow_plugin_ms ?? 3000);
        if (threshold > 0 && ms >= threshold) {
            const last = this.warned.get(key) ?? 0;
            // 同一插件 60s 内只告警一次
            if (Date.now() - last > 60000) {
                this.warned.set(key, Date.now());
                if (isBadgeLogStyle())
                    return threshold;
                util.makeLog('warn', `${entry.name}(${key}) 本次耗时 ${ms}ms，超过阈值 ${threshold}ms${scene ? ` · ${scene}` : ''}`, '慢插件');
            }
        }
        return 0;
    }
    remove(key) {
        for (const k of this.map.keys())
            if (k === key || k.startsWith(`${key}/`))
                this.map.delete(k);
    }
    list() {
        return [...this.map.values()].sort((a, b) => b.total - a.total);
    }
    reset() {
        this.map.clear();
        this.warned.clear();
    }
    /** 文本总结（#性能 指令） */
    summary(limit = 15) {
        const list = this.list();
        if (!list.length)
            return '暂无性能数据（config/jiuli.yaml → perf.metrics）';
        const lines = ['插件性能统计（按总耗时排序）', ''];
        for (const i of list.slice(0, limit))
            lines.push(`${i.name.padEnd(12, ' ')} 调用${String(i.count).padStart(5)}次 总${(i.total / 1000).toFixed(2)}s 均${(i.total / i.count).toFixed(1)}ms 最大${i.max}ms`);
        return lines.join('\n');
    }
}
export default new Metrics();
