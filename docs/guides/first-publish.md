# Publish each package once by hand, then let CI release

This guide is for the owner of the `@packmein` npm scope. Only the owner runs these steps, because they use the owner's npm account. The steps come from npm and pnpm documentation as of December 2026. The owner reported the first publish of `@packmein/core` done on 2026-12-03. Nobody on this project has yet run the rollback or trusted publisher steps.

## Prepare the npm account

1. Turn on 2FA (two-factor authentication): on npmjs.com, open your profile picture, then **Account**, then **Enable 2FA**. npm's page describes only security keys, which include Touch ID and Windows Hello. Keep the recovery codes in a password manager. Logging in with a recovery code blocks publishing for 72 hours ([npm: configuring 2FA](https://docs.npmjs.com/configuring-two-factor-authentication)).
2. Check that `packmein` is your npm username, or an organization in which you may publish. Each user and organization gets the scope matching its name ([npm: scopes](https://docs.npmjs.com/about-scopes)).

## Publish a version by hand from a fresh clone

The steps below use `0.0.1`, the number of the first publish. SemVer treats every `0.y.z` version as [initial development](https://semver.org/#spec-item-4) and suggests starting at `0.1.0`. Our opinion is to keep `0.1.0` for the first release that saves a page. To publish another number, change the manifest in a pull request first.

Run these after the manifest change is on `main`. First build and read the tarball, before you log in, so that no build runs while a token is stored. `make ci` takes several minutes and needs Google Chrome.

**Stop at the first command that fails.** Start in a folder that has no `packmein-release` yet, because `git clone` refuses to reuse one. To use an old clone instead, run `git switch main && git pull --ff-only && make ci` inside it, then continue from `cd packages/core`.

For a later version, replace `0.0.1` wherever these steps use it: the tarball name in `tar` and `pnpm publish`, the manifest check and the install check. The file list grows as sources are added.

```sh
git clone https://github.com/permpress/packmein.git packmein-release
cd packmein-release
make doctor
make ci
cd packages/core
pnpm pack --pack-destination ../../..    # builds; writes the tarball beside the clone
cd ../..
tar -tzf ../packmein-core-0.0.1.tgz      # the file list
tar -xzOf ../packmein-core-0.0.1.tgz package/package.json
```

The list should hold 11 files under `package/`: `package.json`, `README.md`, `LICENSE`, two sources in `src/` and six built files in `dist/`. The manifest should show version `0.0.1` and public access. Then publish that file from the clone:

```sh
pnpm login
pnpm publish ../packmein-core-0.0.1.tgz --access public; pnpm logout
```

**Log out after a failure too.** The `;` runs `pnpm logout` whether publishing succeeds or fails. After an interrupted command, run it yourself. [pnpm logout](https://pnpm.io/cli/logout) revokes the token.

The pnpm documentation does not describe publishing a tarball in full, so the first two points come from the pnpm 12.23.0 source.

- Publishing a tarball runs no build or other lifecycle script ([publish command](https://github.com/pnpm/pnpm/blob/v12.23.0/pnpm/crates/cli/src/cli_args/publish.rs)).
- Git checks still apply to the folder you publish from. pnpm refuses unless that clone is clean, on `main` and up to date ([git checks](https://github.com/pnpm/pnpm/blob/v12.23.0/pnpm/crates/publish/src/git_checks.rs)). A tarball inside the clone would make it unclean.
- Scoped packages are private unless published as public ([npm: scoped public packages](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages)). Without the flag, pnpm reads `publishConfig.access` from the manifest ([pnpm publish](https://pnpm.io/cli/publish)).
- Publishing needs 2FA. pnpm prompts for a one-time password, or prints an address for approval in the browser ([pnpm publish](https://pnpm.io/cli/publish), [pnpm login](https://pnpm.io/cli/login)).
- **Pack with `pnpm`, not `npm`.** pnpm adds the repository's root `LICENSE` to the package ([pnpm publish](https://pnpm.io/cli/publish)). A local `npm pack` of the same folder left the license out.

Then check the result from an empty folder:

```sh
npm install @packmein/core@0.0.1
node -e "import('@packmein/core').then((m) => console.log(m.ERROR_CODES))"
```

## If npm answers E402, publish the tarball with `npm`

On 2026-12-03 a publish attempt by the owner failed with this error:

```text
npm error code E402
npm error 402 Payment Required - PUT https://registry.npmjs.org/@packmein%2fcore - You must sign up for private packages
```

The message shows that the registry treated the upload as private. Scoped packages are private unless the publish asks for public access ([npm: scoped public packages](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages)), so we infer that the request did not ask. We do not know why: the manifest and the `pnpm publish` command above both ask for public access, and we did not see the exact command that failed. We suggested publishing the same tarball with `npm`, from the clone, with your version number and on one line:

```sh
npm login
npm publish ../packmein-core-0.0.1.tgz --access=public; npm logout
```

The owner then reported "publishing done", without saying which command succeeded. Still pack with `pnpm`, because `pnpm pack` adds the license.

## Configure the trusted publisher when the release workflow is ready

**Wait until the release workflow is on `main` and a new version is ready.** The workflow is `.github/workflows/release.yml`; it publishes with `npm publish`, which is the allowed action to select below. It publishes a version only when the push that set the version merges, so configure the publisher when the first version pull request is ready to merge (see [CI and release](../agents/ci-and-release.md)). The registry listed `@packmein/core` 0.0.0 and not 0.0.1 on 2026-12-03. A new trusted publisher expires unless its first publish succeeds within two days ([npm: trusted publishing](https://docs.npmjs.com/trusted-publishers)).

On npmjs.com, open the settings of `@packmein/core`, find **Trusted Publisher** and choose **GitHub Actions**. Enter:

| Field | Value |
|---|---|
| Organization or user | `permpress` |
| Repository | `packmein` |
| Workflow filename | `release.yml`, after checking the name of the merged file |
| Environment name | leave empty |
| Allowed actions | select `npm publish`; leave dist-tag management off |

- Select `npm publish` because new configurations otherwise allow only staged publishing, where a person approves each release. You said "the pipeline will perform releases", which we read as no per-release approval.
- Check every field. npm does not verify them when you save, and they are case-sensitive.

The `npm trust` command should configure the same publisher without the website. It needs npm 11.15.0 or later and 2FA ([npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust)). Log in with `npm` first, because you logged out after publishing:

```sh
npm login
npm trust github @packmein/core --file release.yml --repo permpress/packmein --allow-publish; npm logout
```

The `;` logs out even when `npm trust` fails. After an interrupted command, run `npm logout` yourself.

After the first release from CI succeeds, open the package's **Settings**, then **Publishing access**. Select **Require two-factor authentication and disallow tokens** and save. Revoke any npm token you no longer need ([npm: publishing access](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification)).

Each later package needs the same two stages. Publish it once by hand, because the package must already exist before it can trust a publisher ([npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust)). Then configure its own publisher.

## These points are unverified

- Whether npm still lets you set up an authenticator app as a new second factor: the pages above mention only security keys.
- How many trusted publishers a package may have. The trusted publishing page says up to 10, and the `npm trust` page says one.
- Whether the published package installs. We have not queried the registry or tried it.
- Which command completed the first publish, and why the first attempt got E402.
- What removing a whole package takes with it. We infer that its trusted publisher and settings go too.

## Roll back by deprecating the version and publishing a fixed one

A published version number can never be used again, even after unpublishing. So leave a bad version in place, fix the fault, and publish the next patch version, such as `0.0.2`. Raise the number in a pull request. After it merges, follow the publish steps from a fresh or updated clone, with the new number in place of `0.0.1`. Once the release workflow exists, release through it instead.

The commands below call the bad version `0.0.1` and the fix `0.0.2`, so replace both as needed. Then deprecate the bad version, which stays installable with a warning ([npm: deprecating](https://docs.npmjs.com/deprecating-and-undeprecating-packages-or-package-versions)):

```sh
npm login
npm deprecate @packmein/core@0.0.1 "Broken: use 0.0.2"; npm logout
```

`npm` needs its own login. It saves its token in `.npmrc` ([npm login](https://docs.npmjs.com/cli/v11/commands/npm-login)), while `pnpm` saves one in its own `auth.ini` ([pnpm login](https://pnpm.io/cli/login)). [npm logout](https://docs.npmjs.com/cli/v11/commands/npm-logout) ends the token's session.

To stop CI from publishing, delete the trusted publisher in the package's settings.

## Unpublish only to withdraw a leaked secret

**Rotate the secret first, and do it even if unpublishing succeeds.** Anyone may already have downloaded the package. Within 72 hours you may unpublish if no public package depends on it. Later, [further conditions](https://docs.npmjs.com/policies/unpublish) apply.

If you can, publish a fixed version first. Then this command removes the bad version and keeps the package:

```sh
npm login
npm unpublish @packmein/core@0.0.1; npm logout
```

While `0.0.1` is the only version, npm refuses unless you add `--force` ([npm source](https://github.com/npm/cli/blob/latest/lib/commands/unpublish.js)). With `--force`, the registry removes the whole package ([npm unpublish](https://docs.npmjs.com/cli/v11/commands/npm-unpublish)):

- expect to lose its trusted publisher and settings, and to configure them again;
- you cannot publish the package again for 24 hours;
- `0.0.1` stays used, so the next publish needs a new number.
