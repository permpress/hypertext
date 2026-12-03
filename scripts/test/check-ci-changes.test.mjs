import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

// The shell script of the CI step that decides whether the code checks run.
function classifierScript() {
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
  const write = (path, text = `${path}\n`) => {
    mkdirSync(dirname(join(repository, path)), { recursive: true })
    writeFileSync(join(repository, path), text)
  }
  try {
    git('init', '-q')
    write('packages/core/README.md')
    // Gives a move into docs/ a folder to land in.
    write('docs/index.md')
    git('add', '-A')
    git('commit', '-qm', 'base')
    const base = git('rev-parse', 'HEAD')
    change({ write, git })
    git('add', '-A')
    git('commit', '-qm', 'change', '--allow-empty')
    const output = join(repository, '.git', 'output')
    execFileSync('bash', ['-eo', 'pipefail', '-c', classifierScript()], {
      cwd: repository,
      env: { ...process.env, BASE: base, GITHUB_OUTPUT: output },
    })
    return readFileSync(output, 'utf8').trim() === 'code=true'
  } finally {
    rmSync(repository, { recursive: true, force: true })
  }
}

test('a change to documents only skips the code checks', () => {
  const writeDocuments = ({ write }) => {
    write('docs/a.md')
    write('README.md')
  }
  assert.equal(runsCodeChecks(writeDocuments), false)
})

test('a pull request that changes no file skips the code checks', () => {
  assert.equal(
    runsCodeChecks(() => {}),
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
  const changes = {
    edit: ({ write }) => write('packages/core/README.md', 'new text\n'),
    delete: ({ git }) => git('rm', '-q', 'packages/core/README.md'),
    'move away': ({ git }) => git('mv', 'packages/core/README.md', 'docs/core.md'),
  }
  for (const [name, change] of Object.entries(changes))
    assert.equal(runsCodeChecks(change), true, name)
})

test('a change under packages/ that looks like a document runs the code checks', () => {
  const changes = {
    'a note among the sources': ({ write }) => write('packages/core/src/notes.md'),
    'a note beside the manifest': ({ write }) => write('packages/core/CHANGELOG.md'),
  }
  for (const [name, change] of Object.entries(changes))
    assert.equal(runsCodeChecks(change), true, name)
})
