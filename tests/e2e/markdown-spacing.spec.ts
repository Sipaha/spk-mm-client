import { expect, test, type Locator } from '@playwright/test'
import { fakePost, feed, removeServerFromMenu, repliesLink, signInAlice, threadFeed } from './helpers'

async function expectParagraphRhythm(markdown: Locator) {
  await expect(markdown.locator(':scope > p')).toHaveCount(3)
  const metrics = await markdown.evaluate((el) => {
    const paragraphs = [...el.querySelectorAll(':scope > p')]
    const boxes = paragraphs.map((p) => p.getBoundingClientRect())
    return {
      gap: boxes[1].top - boxes[0].bottom,
      lineHeight: parseFloat(getComputedStyle(paragraphs[0]).lineHeight),
      firstHeight: boxes[0].height,
      firstMargin: getComputedStyle(paragraphs[0]).marginTop,
      lastMargin: getComputedStyle(paragraphs[2]).marginBottom,
      breaks: paragraphs[0].querySelectorAll('br').length,
    }
  })
  expect(metrics.gap).toBe(8)
  expect(metrics.breaks).toBe(1)
  expect(metrics.firstHeight).toBe(metrics.lineHeight * 2)
  expect(metrics.firstMargin).toBe('0px')
  expect(metrics.lastMargin).toBe('0px')
}

test.afterEach(async ({ page }) => {
  if (await page.getByRole('button', { name: 'Server menu' }).isVisible().catch(() => false)) await removeServerFromMenu(page)
})

test('blank lines separate message paragraphs in preview, channel and thread', async ({ page }) => {
  await page.setViewportSize({ width: 1376, height: 900 })
  await signInAlice(page)
  const raw = 'Диагностика PostgreSQL\nОкружение: Debian, PostgreSQL 12.7.\n\nПодтверждённый стек обоих процессов: **NFS lookup**. Проверяем состояние процессов и результаты диагностики.\n\nВлияние: очистка старых версий строк задерживается.\nСервер продолжает обслуживать остальные запросы.'
  const box = page.getByRole('textbox', { name: 'Message' })
  await box.fill(raw)
  await page.getByRole('button', { name: 'Show preview' }).click()
  await expectParagraphRhythm(page.getByRole('region', { name: 'Message preview' }).locator('.md'))
  await page.getByRole('button', { name: 'Back to editing' }).click()
  await box.fill('')

  const id = await fakePost(page, 'c-town', 'bob', raw)
  const post = feed(page).locator(`article[data-post-id="${id}"]`)
  await expectParagraphRhythm(post.locator('.md'))
  await fakePost(page, 'c-town', 'carol', 'Короткий ответ.', id)
  await repliesLink(page, 'Диагностика PostgreSQL', 1).click()
  await expectParagraphRhythm(threadFeed(page).locator(`article[data-post-id="${id}"] .md`))
  const short = threadFeed(page).locator('.md', { hasText: 'Короткий ответ.' })
  await expect(short).toBeVisible()
  await expect(short.locator('p')).toHaveCSS('margin-top', '0px')
  await expect(short.locator('p')).toHaveCSS('margin-bottom', '0px')
  await page.screenshot({ path: process.env.PARAGRAPH_SCREENSHOT ?? test.info().outputPath('paragraphs.png'), fullPage: true })
})

async function expectWrappedCodeBlocks(markdown: Locator) {
  await expect(markdown.locator('pre')).toHaveCount(2)
  const metrics = await markdown.evaluate((el) => {
    const pres = [...el.querySelectorAll('pre')]
    return pres.map((pre) => {
      const style = getComputedStyle(pre)
      const tops = new Set<number>()
      const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) {
          if (rect.width > 0 && rect.height > 0) tops.add(Math.round(rect.top))
        }
      }
      return {
        whiteSpace: style.whiteSpace,
        overflowWrap: style.overflowWrap,
        scrollWidth: pre.scrollWidth,
        clientWidth: pre.clientWidth,
        visualLines: tops.size,
        text: pre.textContent ?? '',
      }
    })
  })
  const [plain, highlighted] = metrics
  for (const block of metrics) {
    expect(block.whiteSpace).toBe('pre-wrap')
    expect(block.overflowWrap).toBe('anywhere')
    expect(block.scrollWidth).toBeLessThanOrEqual(block.clientWidth)
  }
  // Plain block has 4 non-empty logical lines; the long prose line and long unbroken token must wrap.
  expect(plain.visualLines).toBeGreaterThanOrEqual(6)
  expect(plain.text).toContain('Проверил все 54 активные задачи в EDMSSUP:\n\n  Чужая сентябрьская история')
  // Language-tagged single logical line must also wrap onto multiple visual lines.
  expect(highlighted.visualLines).toBeGreaterThanOrEqual(2)
}

test('fenced code blocks wrap long lines in preview, channel and thread without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 })
  await signInAlice(page)
  const unbroken = `token_${'a'.repeat(140)}`
  const raw = [
    'По поводу проблем с переносом разобрался:',
    '',
    '```',
    'Проверил все 54 активные задачи в EDMSSUP:',
    '',
    '  Чужая сентябрьская история (2026-09-10 .. 2026-09-16, всего 308 записей) есть во всех 53 старых задачах — с EDMSSUP-2 по EDMSSUP-71, и это воспроизводится стабильно при каждой проверке длинной строки.',
    unbroken,
    'Для сравнения проверил ASP-1..21 — там чисто (0 чужих записей).',
    '```',
    '',
    '```bash',
    'kubectl --namespace=production-cluster-eu-central-1 get pods --selector=app.kubernetes.io/component=mattermost-sync-worker --output=wide --show-labels --sort-by=.metadata.creationTimestamp',
    '```',
  ].join('\n')

  const box = page.getByRole('textbox', { name: 'Message' })
  await box.fill(raw)
  await page.getByRole('button', { name: 'Show preview' }).click()
  await expectWrappedCodeBlocks(page.getByRole('region', { name: 'Message preview' }).locator('.md'))
  await page.getByRole('button', { name: 'Back to editing' }).click()
  await box.fill('')

  const id = await fakePost(page, 'c-town', 'bob', raw)
  const post = feed(page).locator(`article[data-post-id="${id}"]`)
  await expectWrappedCodeBlocks(post.locator('.md'))
  expect(await feed(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)

  await fakePost(page, 'c-town', 'carol', 'Подтверждаю перенос в треде.', id)
  await repliesLink(page, 'По поводу проблем с переносом разобрался:', 1).click()
  await expectWrappedCodeBlocks(threadFeed(page).locator(`article[data-post-id="${id}"] .md`))
  expect(await threadFeed(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)

  await page.screenshot({ path: process.env.CODE_WRAP_SCREENSHOT ?? test.info().outputPath('code-wrap.png'), fullPage: true })
})
