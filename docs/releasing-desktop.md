# OpenDesign TV 桌面端正式发版

以下用 `0.1.1` 举例。换版本时，把示例中的 `0.1.1` 改成目标版本。命令从仓库根目录执行，使用已登录且有仓库权限的 GitHub CLI。安装包由 GitHub Actions 构建、整理和上传。

## 1. 通过普通 PR 改桌面端版本

从最新的 `main` 新建分支，执行以下命令。

```sh
(cd desktop && npm version 0.1.1 --no-git-tag-version)
git diff -- desktop/package.json desktop/package-lock.json
```

确认 `desktop/package.json` 的 `version`、`desktop/package-lock.json` 的顶层 `version` 和 `packages[""].version` 一致。把两个文件提交到同一个 PR。合入 `main` 后再打包，记下要发布的提交 SHA。此时不要创建 tag。

## 2. 在 main 上打候选包

```sh
gh workflow run desktop-candidate.yml -R github.com/nexu-io/opendesign-tv --ref main -f include_mac_x64=true
```

[Desktop candidates](https://github.com/nexu-io/opendesign-tv/actions/workflows/desktop-candidate.yml) 默认启用 macOS 签名和公证，默认 `api_env=prod`。正式版必须显式启用 Intel Mac 构建。测试环境包用 `-f api_env=test`，仅供测试，**不要用于正式发版**。

用下面的命令找到刚触发的构建。核对 `headSha` 和运行链接，等 `conclusion` 为 `success`，复制该行的 `databaseId` 作为候选构建的 run ID。

```sh
gh run list -R github.com/nexu-io/opendesign-tv --workflow desktop-candidate.yml --branch main \
  --limit 5 --json databaseId,headSha,conclusion,url
```

## 3. 从候选包创建草稿

运行下面的命令，按提示粘贴上一步的 run ID。若有已合入 `main` 的发布说明，在命令末尾追加 `-f notes_path=仓库内相对路径`。只想预演时改用 `-f dry_run=true`，不会创建草稿。

```sh
printf 'Desktop candidates run ID: '
read -r RUN_ID
gh workflow run desktop-release.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f candidate_run_id="$RUN_ID" -f tag=v0.1.1 -f prerelease=false -f dry_run=false
```

等[创建草稿的工作流](https://github.com/nexu-io/opendesign-tv/actions/workflows/desktop-release.yml)成功，在 [Releases](https://github.com/nexu-io/opendesign-tv/releases) 打开草稿。核对 tag、候选构建的目标提交和发布说明。默认不构建 Linux 时，应有以下 11 个资产。

```text
OpenDesign-TV-0.1.1-mac-arm64.dmg
OpenDesign-TV-0.1.1-mac-arm64.zip
OpenDesign-TV-0.1.1-mac-arm64.zip.blockmap
OpenDesign-TV-0.1.1-mac-x64.dmg
OpenDesign-TV-0.1.1-mac-x64.zip
OpenDesign-TV-0.1.1-mac-x64.zip.blockmap
OpenDesign-TV-0.1.1-win-x64-setup.exe
OpenDesign-TV-0.1.1-win-x64-setup.exe.blockmap
latest-mac.yml
latest.yml
SHA256SUMS.txt
```

**发布后保留完整的 GitHub 资产。** 已安装原版 0.1.0 的用户从 GitHub Release 检查更新，需要更新清单、ZIP、EXE 和对应的 blockmap。用户升级到使用 R2 更新源的新版后，后续更新才会走 R2。

## 4. 人工发布并确认 R2 同步

在草稿中勾选「Set as the latest release」，确认未勾选预发布，再点「Publish release」。发布会自动触发 [Sync desktop release](https://github.com/nexu-io/opendesign-tv/actions/workflows/release-sync.yml)。

确认对应 tag 的运行成功，并在摘要中核对 R2 已更新。正式版文件位于 `stable/0.1.1/`。同步还会更新 `stable/latest.json`、两个更新源 `stable/latest-mac.yml` 和 `stable/latest.yml`，以及 `stable/latest/` 下的三个固定下载地址。

## 5. 从公网验证更新源和下载地址

在同一个终端中依次执行。两份清单都应返回 HTTP 200 和 `Cache-Control: no-cache`。核对 `version` 为 `0.1.1`，每个 `url` 和顶层 `path` 都以 `0.1.1/` 开头。Mac 清单应先列 x64 ZIP，再列 arm64 ZIP。

```sh
base=https://releases.open-design.ai/opentv/desktop/stable
version=0.1.1
for feed in latest-mac.yml latest.yml; do
  curl --suppress-connect-headers -fsSi "$base/$feed" | grep -Ei '^(HTTP/|cache-control:|version:|path:| *- url:)'
done
```

三个固定地址都应返回 HTTP 200。核对 `Content-Disposition` 中的文件名包含目标版本，例如 `OpenDesign-TV-0.1.1-mac-arm64.dmg`。

```sh
for suffix in mac-arm64.dmg mac-x64.dmg win-x64-setup.exe; do
  curl --suppress-connect-headers -fsSI "$base/latest/OpenDesign-TV-$suffix" | grep -Ei '^(HTTP/|content-disposition:)'
done
```

分别请求两个 ZIP 的第一个字节。应返回 HTTP 206 和 `Content-Range: bytes 0-0/文件总字节数`。如果返回 200，说明服务器没有按范围响应。

```sh
for arch in arm64 x64; do
  curl --suppress-connect-headers -fsS --range 0-0 --max-filesize 1024 -D - -o /dev/null \
    "$base/$version/OpenDesign-TV-$version-mac-$arch.zip" | grep -Ei '^(HTTP/|content-range:)'
done
```

## 6. 在 Mac 上验证自动升级

将已签名、版本号低于目标版本的正式包放到「应用程序」目录。按 ⌘Q 完全退出后，联网重新打开。按**当前安装的客户端**选择验收步骤。

- **原版 0.1.0** 从 GitHub 检查更新。后台下载完成后会弹窗询问是否重启安装。核对目标版本并点击「重启安装」，重开后在「关于」中核对版本并打开已有项目。
- **包含 [#338](https://github.com/nexu-io/opendesign-tv/pull/338) 的版本** 从 R2 后台下载。打开项目并编辑画布，记下改动。看到更新就绪的静音通知后忽略它，按 ⌘Q 完全退出（仅关闭窗口不会退出）。等安装完成后重新打开，在「关于」中核对版本，再回到原画布确认改动已保存。

未授权通知时，后台更新就绪后，打开应用菜单，确认「重启以安装」和目标版本只出现一次。也可用「检查更新」确认已就绪，选择「稍后」再退出。若没有发现更新，核对当前版本、正式包标识、对应更新源和 ZIP 是否可访问。

## 同版本重出

[#333](https://github.com/nexu-io/opendesign-tv/pull/333) 已合入。仅在明确批准覆盖已发布的 Latest 版本时使用 `replace_existing=true`。先用 `dry_run=true` 预演并核对新旧 SHA 和资产清单。实际替换会强制移动 tag 并删除旧资产，下载可能短暂中断。相同版本号不会触发客户端自动升级。

替换成功后不会触发新的发布事件。核对 GitHub 资产后，手动同步对应 tag 到 R2，随后重复第 5 步。若替换中断，先按日志核对 tag 和缺失的资产，修复后再同步。

```sh
gh workflow run release-sync.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f tag=v0.1.1 -f dry_run=false -f notify=false
```

## 分批推送与退回

待合入 [#334](https://github.com/nexu-io/opendesign-tv/pull/334)。
