import fs from 'node:fs/promises'
import path from 'node:path'
import net from 'node:net'
import { lookup as dnsLookup } from 'node:dns/promises'
import lodash from 'lodash'
import { JiuLiPlugin, cfg } from 'jiuli'

/** 群词条缓存（module 级，供同一插件实例共享） */
export const messageMap = {}

const MAX_MEDIA_BYTES = 100 * 1024 * 1024
const BLOCKED_ADDRESSES = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]) {
  BLOCKED_ADDRESSES.addSubnet(address, prefix, 'ipv4')
}
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
]) {
  BLOCKED_ADDRESSES.addSubnet(address, prefix, 'ipv6')
}

function isPrivateAddress(address) {
  let ip = String(address || '').toLowerCase()
  const zone = ip.indexOf('%')
  if (zone >= 0) ip = ip.slice(0, zone)
  const family = net.isIP(ip)
  if (!family) return true
  if (family === 6 && ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7)
    if (net.isIP(mapped) === 4) return BLOCKED_ADDRESSES.check(mapped, 'ipv4')
  }
  return BLOCKED_ADDRESSES.check(ip, family === 4 ? 'ipv4' : 'ipv6')
}

async function resolvePublicHttpUrl(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('非法的媒体链接')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('不支持的媒体协议')
  if (url.username || url.password) throw new Error('不支持带凭据的媒体链接')

  const host = url.hostname.replace(/^\[|\]$/g, '')
  let addresses
  if (net.isIP(host)) addresses = [host]
  else {
    try {
      addresses = (await dnsLookup(host, { all: true, verbatim: true })).map(item => item.address)
    } catch {
      throw new Error('媒体域名解析失败')
    }
  }
  if (!addresses.length || addresses.some(isPrivateAddress)) throw new Error('不允许访问内网地址')
  return url
}

async function fetchPublicMedia(raw) {
  let url = await resolvePublicHttpUrl(raw)
  for (let hop = 0; hop <= 4; hop++) {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      try {
        await res.body?.cancel()
      } catch {}
      if (!location) throw new Error('媒体重定向无效')
      if (hop === 4) throw new Error('媒体重定向次数过多')
      url = await resolvePublicHttpUrl(new URL(location, url).href)
      continue
    }
    if (!res.ok) throw new Error(`媒体下载失败：HTTP ${res.status}`)
    const declared = Number(res.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_MEDIA_BYTES) throw new Error('词条媒体过大')

    const reader = res.body.getReader()
    const chunks = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MAX_MEDIA_BYTES) {
        await reader.cancel()
        throw new Error('词条媒体过大')
      }
      chunks.push(Buffer.from(value))
    }
    return Buffer.concat(chunks)
  }
  throw new Error('媒体重定向次数过多')
}

function safeMediaName(name) {
  const value = String(name ?? '').trim()
  if (!value || value === '.' || value === '..' || value.length > 120) return ''
  if (/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(value)) return ''
  return value
}

/**
 * 添加消息（词条）
 *
 * #添加 <关键词>      —— 进入添加模式，发送内容后 #结束添加
 * #全局添加 <关键词>  —— 全局词条（仅主人）
 * #删除 <关键词> / #全局删除 <关键词>
 * #消息列表 [页码]    —— 查看词条（#词条列表 / #消息 <关键词> 搜索）
 *
 * 触发：群内直接发送关键词即回复（回复方式受群配置 addReply/addAt/addRecall 控制）
 */
export default class Add extends JiuLiPlugin {
  constructor() {
    super({
      name: '添加消息',
      dsc: '添加消息',
      event: 'message',
      priority: Infinity,
      rule: [
        { reg: '^#(全局)?添加', fnc: 'add' },
        { reg: '^#(全局)?删除', fnc: 'del' },
        { reg: '', fnc: 'getMessage', log: false },
        { reg: '^#(全局)?(消息|词条)', fnc: 'list' },
      ],
    })

    this.path = 'data/messageJson/'
  }

  async init() {
    await Bot.mkdir(this.path)
  }

  /** 群号 key */
  get grpKey() {
    return `Yz:group_id:${this.e.user_id}`
  }

  /** #添加 */
  async add() {
    this.isGlobal = Boolean(this.e.msg.match(/^#全局/))
    await this.getGroupId()

    if (!this.group_id) return this.reply('请先在群内触发消息，确定添加的群')

    await this.initMessageMap()

    if (!this.checkAuth()) return false
    /** 获取关键词 */
    this.getKeyWord()
    if (!this.keyWord) return this.reply('添加错误：没有关键词')

    this.e.keyWord = this.keyWord
    /** 固定目标群：后续消息（含别人在别的群说话）不能改写它 */
    this.e.addGroupId = this.group_id
    this.e.message = []
    this.setContext('addContext')

    return this.reply('请发送添加内容，完成后发送#结束添加', true, { at: true })
  }

  /** 获取群号 */
  async getGroupId() {
    if (this.isGlobal) {
      this.group_id = 'global'
      return this.group_id
    }

    if (this.e.isGroup) {
      this.group_id = this.e.group_id
      redis.setEx(this.grpKey, 2592000, String(this.group_id))
      return this.group_id
    }

    return (this.group_id = await redis.get(this.grpKey))
  }

  checkAuth() {
    if (this.e.isMaster) return true
    if (this.isGlobal) {
      this.reply('暂无权限，只有主人才能操作')
      return false
    }

    const groupCfg = cfg.getGroup(this.e.self_id, this.group_id)
    if (groupCfg.addLimit == 2) {
      this.reply('暂无权限，只有主人才能操作')
      return false
    }
    if (groupCfg.addLimit == 1 && !this.e.member?.is_admin) {
      this.reply('暂无权限，只有管理员才能操作')
      return false
    }
    if (groupCfg.addPrivate != 1 && !this.e.isGroup) {
      this.reply('禁止私聊添加')
      return false
    }

    return true
  }

  /** 获取添加关键词 */
  getKeyWord() {
    this.e.isGlobal = Boolean(this.e.msg.match(/^#全局/))
    this.keyWord = this.trimAlias(String(this.e.raw_message).replace(/#(全局)?(添加|删除)/, '').trim())
  }

  /** 过滤别名 */
  trimAlias(msg) {
    const groupCfg = cfg.getGroup(this.e.self_id, this.group_id)
    let alias = groupCfg.botAlias
    if (!Array.isArray(alias)) alias = [alias]

    for (const name of alias) if (name && msg.startsWith(name)) msg = lodash.trimStart(msg, name).trim()

    return msg
  }

  /** 添加内容（上下文方法） */
  async addContext() {
    const context = this.getContext('addContext')
    this.isGlobal = context.isGlobal
    /** 用发起时固定的目标群，避免中途被别的群（或别人的消息）改写 */
    this.group_id = context.addGroupId
    if (!this.group_id) {
      this.finish('addContext')
      return this.reply('添加已失效，请重新添加')
    }
    if (!this.isGlobal && this.e.isGroup && String(this.e.group_id) !== String(this.group_id)) return 'continue'
    this.keyWord = context.keyWord

    if (!this.e.msg?.includes('#结束添加')) {
      for (const i of this.e.message) {
        if (i.url) {
          i.file = await this.saveFile(i)
          delete i.url
          delete i.fid
        } else if (i.file !== undefined) {
          // 只保存本插件自己落盘的文件，别把消息里的本地路径原样存下来
          continue
        }
        if (i.type == 'at' && i.qq == this.e.self_id) continue
        context.message.push(i)
      }
      return
    }

    this.finish('addContext')
    if (!context.message?.length) return this.reply('添加错误：没有添加内容')

    if (!messageMap[this.group_id]) messageMap[this.group_id] = new Map()

    let message = messageMap[this.group_id].get(this.keyWord)
    if (Array.isArray(message)) message.push(context.message)
    else message = [context.message]
    messageMap[this.group_id].set(this.keyWord, message)
    if (message.length > 1) this.keyWord += `(${message.length})`

    await this.saveJson()
    return this.reply(`添加成功：${this.keyWord}`)
  }

  async saveJson() {
    const obj = {}
    for (const [k, v] of messageMap[this.group_id]) obj[k] = v
    /** 运行期间数据目录被清理时自愈 */
    await Bot.mkdir(this.path)
    await fs.writeFile(`${this.path}${this.group_id}.json`, JSON.stringify(obj, '', '\t'))
  }

  async saveFile(data) {
    const group = String(this.group_id ?? '')
    const type = String(data?.type ?? '')
    if (!/^(?:\d+|global)$/.test(group)) throw new Error('非法的群号')
    if (!/^[a-z0-9_-]{1,24}$/i.test(type)) throw new Error('不支持的消息段类型')

    const source = typeof data?.url === 'string' ? data.url : ''
    let buffer
    if (source.startsWith('base64://')) buffer = Buffer.from(source.slice(9), 'base64')
    else if (/^https?:\/\//i.test(source)) buffer = await fetchPublicMedia(source)
    else throw new Error('不支持的媒体地址')

    const fileName = safeMediaName(data.name)
    const file = await Bot.fileType({ ...data, file: buffer, name: fileName || undefined })
    if (!Buffer.isBuffer(file?.buffer)) throw new Error('词条媒体读取失败')
    const safeName = safeMediaName(file.name)
    if (!safeName) throw new Error('非法的词条文件名')
    file.name = `${group}/${type}/${safeName}`
    file.path = `${this.path}${file.name}`
    await Bot.mkdir(path.dirname(file.path))
    await fs.writeFile(file.path, file.buffer)
    return file.name
  }

  /** 只允许读取/删除 saveFile 写出的相对路径 */
  storedFilePath(relative) {
    if (typeof relative !== 'string') return null
    if (!/^(?:\d+|global)\/[a-z0-9_-]{1,24}\/(?!\.{1,2}$)[^\\/:*?"<>|\u0000-\u001f\u007f]+$/i.test(relative)) return null
    const root = path.resolve(this.path) + path.sep
    if (!path.resolve(this.path + relative).startsWith(root)) return null
    return `${this.path}${relative}`
  }

  getKeyWordMsg(keyWord) {
    return [...(messageMap[this.group_id].get(keyWord) || []), ...(messageMap.global.get(keyWord) || [])]
  }

  /** 匹配词条并回复（无匹配返回 false 继续后续规则） */
  async getMessage() {
    if (!this.e.raw_message) return false
    this.isGlobal = false

    await this.getGroupId()
    if (!this.group_id) return false

    await this.initMessageMap()
    await this.initGlobalMessageMap()

    this.keyWord = this.trimAlias(this.e.raw_message.trim())

    let msg = this.getKeyWordMsg(this.keyWord)
    if (!msg.length) {
      const index = this.keyWord.match(/\d+$/)?.[0]
      if (index)
        for (let i = 0; i < index.length; i++) {
          const keyWord = this.keyWord.slice(0, this.keyWord.length - index.length + i)
          msg = this.getKeyWordMsg(keyWord)
          if (msg.length) {
            const n = index.slice(-i)
            msg = msg[n - 1]
            if (msg) {
              this.keyWord = `${keyWord}(${n})`
              break
            }
          }
        }
    } else {
      msg = msg[lodash.random(0, msg.length - 1)]
    }
    if (lodash.isEmpty(msg)) return false

    const replay = []
    for (const segment of msg) {
      if (!segment || typeof segment !== 'object') continue
      const item = { ...segment }
      delete item.url
      delete item.fid
      if (item.file !== undefined) {
        const file = this.storedFilePath(item.file)
        if (!file || !(await Bot.fsStat(file))) continue
        item.file = file
      }
      replay.push(item)
    }
    if (!replay.length) return false
    msg = replay

    Bot.makeLog('mark', `[发送消息]${this.e.logText}[${this.keyWord}]`, 'Add')
    const groupCfg = cfg.getGroup(this.e.self_id, this.group_id)
    return this.reply(msg, Boolean(groupCfg.addReply), {
      at: Boolean(groupCfg.addAt),
      recallMsg: groupCfg.addRecall,
    })
  }

  /** 初始化已添加内容 */
  async initMessageMap() {
    if (messageMap[this.group_id]) return
    messageMap[this.group_id] = new Map()

    const file = `${this.path}${this.group_id}.json`
    if (!(await Bot.fsStat(file))) return

    try {
      const message = JSON.parse(await fs.readFile(file, 'utf8'))
      for (const i in message) messageMap[this.group_id].set(i, message[i])
    } catch (err) {
      Bot.makeLog('error', `JSON 格式错误：${file} ${err}`, 'Add')
    }
  }

  /** 初始化全局已添加内容 */
  async initGlobalMessageMap() {
    if (messageMap.global) return
    messageMap.global = new Map()

    const globalPath = `${this.path}global.json`
    if (!(await Bot.fsStat(globalPath))) return

    try {
      const message = JSON.parse(await fs.readFile(globalPath, 'utf8'))
      for (const i in message) messageMap.global.set(i, message[i])
    } catch (err) {
      Bot.makeLog('error', `JSON 格式错误：${globalPath} ${err}`, 'Add')
    }
  }

  delFile(msg) {
    return Promise.allSettled(
      msg.map(i => {
        const file = i && this.storedFilePath(i.file)
        return file ? fs.rm(file) : Promise.resolve()
      }),
    )
  }

  /** #删除 */
  async del() {
    this.isGlobal = this.e.msg.includes('全局')
    await this.getGroupId()
    if (!(this.group_id && this.checkAuth())) return false

    await this.initMessageMap()

    this.getKeyWord()
    if (!this.keyWord) return this.reply('删除错误：没有关键词')

    if (messageMap[this.group_id].has(this.keyWord)) {
      await Promise.allSettled(messageMap[this.group_id].get(this.keyWord).map(this.delFile.bind(this)))
      messageMap[this.group_id].delete(this.keyWord)
      await this.saveJson()
      return this.reply(`删除成功：${this.keyWord}`)
    }

    const index = this.keyWord.match(/\d+$/)?.[0]
    if (index)
      for (let i = 0; i < index.length; i++) {
        const keyWord = this.keyWord.slice(0, this.keyWord.length - index.length + i)
        const msg = messageMap[this.group_id].get(keyWord)
        if (msg) {
          const n = index.slice(-i) - 1
          if (msg[n]) {
            await this.delFile(msg[n])
            msg.splice(n, 1)
            if (!msg.length) messageMap[this.group_id].delete(keyWord)
            await this.saveJson()
            return this.reply(`删除成功：${keyWord}(${n + 1})`)
          }
        }
      }
    return this.reply('删除错误：没有添加此关键词')
  }

  /** #消息列表 / #消息 <关键词> */
  async list() {
    this.isGlobal = Boolean(this.e.msg.match(/^#全局/))

    let page = 1
    const pageSize = 100
    let type = 'list'

    await this.getGroupId()
    if (!this.group_id) return false

    await this.initMessageMap()

    const search = this.e.msg.replace(/^#(全局)?(消息|词条)/, '').trim()
    if (search.match(/^列表/)) page = search.replace(/^列表/, '') || 1
    else type = 'search'

    const list = messageMap[this.group_id]
    if (lodash.isEmpty(list)) return this.reply('暂无消息')

    let arr = []
    if (type == 'list')
      for (const [k, v] of messageMap[this.group_id]) arr.push({ key: k, val: v, num: arr.length + 1 })
    else
      for (const [k, v] of messageMap[this.group_id])
        if (k.includes(search)) arr.push({ key: k, val: v, num: arr.length + 1 })

    const count = arr.length
    arr = arr.reverse()

    if (type == 'list') arr = this.pagination(page, pageSize, arr)
    if (lodash.isEmpty(arr)) return false

    let msg = []
    let num = 0
    for (const i of arr) {
      if (num >= page * pageSize) break
      const keyWord = i.key
      if (!keyWord) continue
      msg.push(`${i.num}. ${keyWord}(${i.val.length})`)
      num++
    }

    let title = `消息列表：第${page}页，共${count}条`
    if (type == 'search') title = `消息${search}：共${count}条`

    msg = [title, msg.join('\n')]
    if (type == 'list' && count > 100) msg.push(`更多内容请翻页查看\n如：#消息列表${Number(page) + 1}`)

    return this.reply(await Bot.makeForwardArray(msg))
  }

  /** 分页 */
  pagination(pageNo, pageSize, array) {
    const offset = (pageNo - 1) * pageSize
    return offset + pageSize >= array.length ? array.slice(offset, array.length) : array.slice(offset, offset + pageSize)
  }
}
