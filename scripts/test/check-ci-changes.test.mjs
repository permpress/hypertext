import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

// The shell script of the CI step that decides whether the code checks run.
function classifier() {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const [, block] = workflow.match(/- id: f\n[\s\S]*?run: \|\n([\s\S]*?)\n\n/)
  return block
}

function runsCodeChecks(change) {
  const repository = mkdtempSync(join(tmpdir(), 'ci-changes-'))
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: repository, encoding: 'utf8' },
    ).trim()
  const write = (path) => {
    mkdirSync(dirname(join(repository, path)), { recursive: true })
    writeFileSync(join(repository, path), `${path}\n`)
  }
  try {
    git('init', '-q')
    write('packages/core/README.md')
    git('add', '-A')
    git('commit', '-qm', 'base')
    const base = git('rev-parse', 'HEAD')
    change({ write, git })
    git('add', '-A')
    git('commit', '-qm', 'change')
    const output = join(repository, '.git', 'output')
    execFileSync('bash', ['-eo', 'pipefail', '-c', classifier()], {
      cwd: repository,
      env: { ...process.env, BASE: base, GITHUB_OUTPUT: output },
    })
    return readFileSync(output, 'utf8').trim() === 'code=true'
  } finally {
    rmSync(repository, { recursive: true, force: true })
  }
}

test('a change to documents only skips the code checks', () => {
  assert.equal(
    runsCodeChecks(({ write }) => ['docs/a.md', 'README.md'].forEach(write)),
    false,
  )
})

test('a change to source runs the code checks', () => {
  assert.equal(
    runsCodeChecks(({ write }) => write('packages/core/src/index.ts')),
    true,
  )
})

test('editing, deleting or moving away a package README runs the code checks', () => {
  const changes = [
    ({ write }) => write('packages/browser/README.md'),
    ({ git }) => git('rm', '-q', 'packages/core/README.md'),
    ({ write, git }) => {
      write('docs/kept.txt')
      git('mv', 'packages/core/README.md', 'docs/core.md')
    },
  ]
  for (const change of changes) assert.equal(runsCodeChecks(change), true)
})
