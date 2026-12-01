import { pathToFileURL } from 'node:url'

const TITLE_SEPARATOR = ' — '
const MAX_TITLE_LENGTH = 256

function decodeEntities(text) {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
}

function cleanTitleItem(text) {
  return decodeEntities(
    text
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\s*\([a-f0-9]{7,40}\)\s*$/i, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

export function summarizeReleaseBody(body) {
  const items = []
  const seen = new Set()
  let inChangelogSection = false

  for (const line of String(body || '').split(/\r?\n/)) {
    if (/^#{2,3}\s+/.test(line)) {
      inChangelogSection = /^###\s+/.test(line)
      continue
    }
    if (!inChangelogSection) continue

    const match = line.match(/^\s*[*-]\s+(.+?)\s*$/)
    if (!match) continue
    const item = cleanTitleItem(match[1])
    const key = item.toLocaleLowerCase()
    if (!item || seen.has(key)) continue
    seen.add(key)
    items.push(item)
  }

  return items.join('；')
}

export function composeReleaseTitle(title, body) {
  const current = String(title || '').trim()
  if (!current) return current
  const summary = summarizeReleaseBody(body)
  if (!summary) return current

  const separatorIndex = current.indexOf(TITLE_SEPARATOR)
  const base = (separatorIndex === -1 ? current : current.slice(0, separatorIndex)).trim()
  const full = `${base}${TITLE_SEPARATOR}${summary}`
  if (full.length <= MAX_TITLE_LENGTH) return full
  return `${full.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`
}

function pullRequestNumbers(output) {
  let prs
  try {
    prs = JSON.parse(output || '[]')
  } catch (error) {
    throw new Error(`无法解析 Release Please 输出：${error.message}`)
  }
  return [...new Set(
    (Array.isArray(prs) ? prs : [prs])
      .map(pr => Number(pr?.number ?? pr))
      .filter(Number.isSafeInteger),
  )]
}

async function updateReleasePullRequests() {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  const repository = process.env.GITHUB_REPOSITORY
  if (!token || !repository) throw new Error('缺少 GH_TOKEN 或 GITHUB_REPOSITORY')

  const api = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '')
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'jiuli-release-title',
  }
  const request = async (path, options = {}) => {
    const response = await fetch(`${api}${path}`, {
      ...options,
      headers: { ...headers, ...options.headers },
    })
    if (!response.ok) throw new Error(`${options.method || 'GET'} ${path} → ${response.status} ${await response.text()}`)
    return response.json()
  }

  for (const number of pullRequestNumbers(process.env.RELEASE_PRS)) {
    const pullRequest = await request(`/repos/${repository}/pulls/${number}`)
    if (pullRequest.state !== 'open' || pullRequest.merged_at) continue
    const title = composeReleaseTitle(pullRequest.title, pullRequest.body)
    if (!title || title === pullRequest.title) continue
    await request(`/repos/${repository}/pulls/${number}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    })
    console.log(`Release PR #${number} 标题已更新：${title}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  updateReleasePullRequests().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
