# Publish `@packmein/core` once by hand, then let CI release

This guide is for the owner of the `@packmein` npm scope. Only the owner runs these steps, because they use the owner's npm account. The steps come from npm and pnpm documentation as of December 2026, and nobody has run the publishing steps for this project yet.

## Prepare the npm account

1. Turn on 2FA (two-factor authentication): on npmjs.com, open your profile picture, then **Account**, then **Enable 2FA**. npm describes security keys, which include Touch ID and Windows Hello. Keep the recovery codes in a password manager. Logging in with a recovery code blocks publishing for 72 hours ([npm: configuring 2FA](https://docs.npmjs.com/configuring-two-factor-authentication)).
2. Check that `packmein` is your npm username, or an organization in which you may publish. Each user and organization gets the scope matching its name ([npm: scopes](https://docs.npmjs.com/about-scopes)).

## Publish version 0.0.1 from a fresh clone

We recommend `0.0.1` for the first publish, and the manifest holds that number. SemVer treats every `0.y.z` version as [initial development](https://semver.org/#spec-item-4) and suggests starting at `0.1.0`. Our opinion is to keep `0.1.0` for the first release that saves a page. To choose another number, change it in a pull request first.

Run these after the manifest change is on `main`. `make ci` takes several minutes and needs Google Chrome.

```sh
git clone https://github.com/permpress/packmein.git packmein-release
cd packmein-release
make doctor
make ci
cd packages/core
pnpm pack --dry-run              # read the file list; uploads nothing
pnpm login
pnpm publish --access public
pnpm logout                      # revokes the token that login stored
```

The list should hold 11 files: `package.json`, `README.md`, `LICENSE`, two sources in `src/` and six built files in `dist/`.

**Publish with `pnpm`, not `npm publish`.** pnpm adds the repository's root `LICENSE` to the package ([pnpm publish](https://pnpm.io/cli/publish)). A local `npm pack` of the same folder left the license out.

- Scoped packages are private unless published as public ([npm: scoped public packages](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages)). The flag repeats the manifest's `publishConfig`.
- Publishing needs 2FA. pnpm prompts for a one-time password, or prints an address for approval in the browser ([pnpm publish](https://pnpm.io/cli/publish), [pnpm login](https://pnpm.io/cli/login)). [pnpm logout](https://pnpm.io/cli/logout) revokes the token.
- pnpm refuses to publish unless the tree is clean, on `main` and up to date.

Then check the result from an empty folder:

```sh
npm install @packmein/core@0.0.1
node -e "import('@packmein/core').then((m) => console.log(m.ERROR_CODES))"
```

## Configure the trusted publisher when the release workflow is ready

**Wait until the release workflow is on `main` and a new version is ready.** The workflow does not exist yet. A new trusted publisher expires unless its first publish succeeds within two days ([npm: trusted publishing](https://docs.npmjs.com/trusted-publishers)).

On npmjs.com, open the settings of `@packmein/core`, find **Trusted Publisher** and choose **GitHub Actions**. Enter:

| Field | Value |
|---|---|
| Organization or user | `permpress` |
| Repository | `packmein` |
| Workflow filename | `release.yml`, after checking the name of the merged file |
| Environment name | empty |
| Allowed actions | select `npm publish`; leave dist-tag management off |

- Select `npm publish` because new configurations otherwise allow only staged publishing, where a person approves each release. You said "the pipeline will perform releases", which we read as no per-release approval.
- Check every field. npm does not verify them when you save, and they are case-sensitive.
- Instead of the website, `npm trust github @packmein/core --file release.yml --repo permpress/packmein --allow-publish` should do the same. It needs npm 11.15.0 or later and 2FA ([npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust)).

After the first release from CI succeeds, open the package's **Settings**, then **Publishing access**. Select **Require two-factor authentication and disallow tokens** and save. Revoke any npm token you no longer need ([npm: publishing access](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification)).

Each later package needs the same two stages: one publish by hand, because a trusted publisher needs an existing package, then its own configuration.

## These points are unverified

- Whether npm still lets you set up an authenticator app as a new second factor: the pages above mention only security keys.
- How many trusted publishers a package may have. The trusted publishing page says up to 10, and the `npm trust` page says one.
- Whether the post-publish install works at once. We have nothing published to try it on.

## Roll back by deprecating, or unpublishing within 72 hours

A published version number can never be used again, even after unpublishing. Within 72 hours you may unpublish if no public package depends on it. Later, [further conditions](https://docs.npmjs.com/policies/unpublish) apply. After removing every version, wait 24 hours before publishing the package again.

```sh
npm deprecate @packmein/core@0.0.1 "Do not use: <reason>"   # keeps it installable, with a warning
npm unpublish @packmein/core@0.0.1                           # removes it
```

See [npm: deprecating](https://docs.npmjs.com/deprecating-and-undeprecating-packages-or-package-versions). To stop CI from publishing, delete the trusted publisher in the package's settings.
