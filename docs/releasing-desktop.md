# OpenDesign TV 桌面端正式发版

以下用 `0.1.1` 举例。换版本时，把示例中的 `0.1.1` 改成目标版本。命令从仓库根目录执行，使用已登录且有仓库权限的 GitHub CLI。安装包由 GitHub Actions 构建、整理和上传。

需要按 PR 打包、交接 Plane 或下载每日测试包，请看[桌面端预览包](desktop-previews.md)。

## 发版前自检

确认目标版本、main 提交 SHA、发布说明、发布批准和各平台验收人。先预演再执行。涉及生产写入、凭据轮换或回滚时，逐项取得负责人和必要的公司审批。只核对变量和 Secret 的名称、作用域与可用状态，避免在日志、截图或工单里暴露值。

| 环节 | 权限、Secrets 与变量 | 核对方法 |
| --- | --- | --- |
| GitHub | 发版人需有仓库 Write 权限，可调度 Actions、查看产物并管理 Release。工作流自带 `GITHUB_TOKEN`，候选验证和发布读取 Actions，发布与同步需要 `contents: write`，正式候选证明作业还需要 `id-token: write`、`attestations: write` | 确认当前仓库、分支、tag 规则和候选 SHA。修改 `.github/` 请仓库管理员审核 |
| macOS | 可供仓库使用的 Secrets `APPLE_SIGNING_CERTIFICATE_BASE64`、`APPLE_SIGNING_CERTIFICATE_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID` | 前两项用于 Developer ID 签名，后三项用于公证。`APPLE_TEAM_ID` 还用于验签和测试渠道安装脚本。核对签名证书有效期及文末 G2 检查 |
| Windows | `windows-signing` Environment 仅允许 main，审批人为 `@heggria`（以实时名单为准）。环境 Secrets 为 `CERTUM_EMAIL`、`CERTUM_OTP`。仓库变量 `WINDOWS_PUBLISHER` 匹配证书 Subject，`WINDOWS_SIGNER=ssign` | 审批人核对运行来源和 SHA。确认签名、会话清理和安装后验签均成功。配置顺序见 [Windows signing](../desktop/README.md#windows-signing) |
| 测试包 | 仓库 Secret `OPENTV_TEST_ENDPOINTS` | 仅用于测试环境包，地址会打入包内，不能含凭据 |
| 候选缓存 | `CLOUDFLARE_R2_CI_CACHE_` 前缀的 Secrets 包括 `BUCKET`、`URL`、`READ_AK`、`READ_SK`、可选 `PUBLIC_ORIGIN`。写缓存使用 `WRITE_AK`、`WRITE_SK` 和受保护的 `ci-cache-write` 环境 | 核对媒体缓存命中或本机构建工具可用。不要把缓存凭据与发布桶凭据混用 |
| 发布桶 | 仓库 Secrets `CLOUDFLARE_R2_RELEASES_AK`、`CLOUDFLARE_R2_RELEASES_SK` 需有目标对象读写权限。仓库变量 `CLOUDFLARE_R2_RELEASES_BUCKET`、`CLOUDFLARE_R2_RELEASES_URL`（S3 端点），可选 `CLOUDFLARE_R2_RELEASES_PUBLIC_ORIGIN`（默认 `https://releases.open-design.ai`） | 确认公网域名、桶和渠道对应。托管 runner 只需访问公网，镜像由内网机器单独核对 |
| 附件与通知 | GitHub 保留全部发布附件。飞书需要变量 `FEISHU_DESKTOP_NOTIFY_ENABLED=true` 和 Secret `FEISHU_DESKTOP_NOTIFY_WEBHOOK`，启用签名时另需 `FEISHU_DESKTOP_NOTIFY_SECRET`，镜像链接可选配 `OPENTV_MIRROR_URL` | 确认此前有无发送成功。正式版首发（默认 10%）自动发卡，之后的扩量和全量同步需选通知，回滚自动通知 |

### 审批环境

下列作业声明受保护的 GitHub Environment，运行到该作业时暂停，等审批人在 Actions 运行页点 **Review deployments** 批准后才读取凭据。四个环境的审批人目前都只有 `@heggria`（以实时名单为准），只允许 main 分支部署；`desktop-production-release` 另外允许 `v*` 标签。

| 环境 | 何时等审批 | 不需要审批 |
| --- | --- | --- |
| `macos-signing` | `desktop-candidate.yml` 中 `profile=release`、`sign=true` 的 Apple 芯片和 Intel 打包作业，在签名、公证之前 | `profile=test` 的签名测试包（可从功能分支触发）、PR 预览和每日测试包、`sign=false` 的构建 |
| `windows-signing` | `WINDOWS_SIGNER=ssign` 时正式候选的 Windows 签名作业 | 未签名 Windows 包和测试包 |
| `desktop-production-release` | `release-sync.yml` 的每次非预演同步：在页面发布草稿后的自动同步、`desktop-release.yml` 选 `publish_and_sync` 后调用的同步、手动调整灰度、全量、最低版本或回滚 | `dry_run=true` 的预演 |
| `runtime-config-stable` | `desktop-signed-config.yml` 选 `channel=stable`，包括 `publish=false` 的预签 | `channel=test` |

一次正式发版通常批三次：候选构建时批 `macos-signing`（Apple 芯片和 Intel 各一个作业，可在同一页一起批）和 `windows-signing`；发布后的 R2 同步和飞书通知批 `desktop-production-release`。之后每次调整灰度、全量或回滚再各批一次。运行时配置只有稳定渠道需要批。

注意：

- 正式版签名只能从 main 触发。在其他分支用 `profile=release`、`sign=true` 打 Mac 包会因环境只允许 main 而失败。
- 发布 tag 须以 `v` 开头（例如 `v0.1.4`）。在页面发布草稿触发的同步运行在 tag 上，不带 `v` 的 tag 无法部署到 `desktop-production-release`。
- `desktop-release.yml` 选 `publish_and_sync=true` 时，`release` 作业先公开 GitHub Release 和 tag，随后的 `sync` 作业才等 `desktop-production-release` 审批。拒绝审批只会挡住 R2 同步和飞书通知，不会撤回 Release。需要先人工把关再公开时，走「保留草稿 → 页面发布」。
- 一个作业只能声明一个环境。签名的 Mac 和 Windows 正式作业不进 `ci-cache-write`，只读 R2 候选缓存、不写回：
  - `cache-maintenance.yml` 在 `media.sh`、`MEDIA.txt` 或该工作流变更时，为 `ubuntu-24.04`、`windows-2025`、`macos-15`、`macos-26`、`macos-15-intel` 预热媒体工具，签名作业照常命中，不用现场编译 FFmpeg。
  - Electron 缓存没有预热，只由 main 上未签名正式构建写入，签名作业基本会未命中，改由 electron-builder 直接下载 Electron（每个平台约 120–145 MB）。
  - 按近期正式候选实测，Electron 缓存命中与未命中时 Mac 签名步骤只差约 5–7 秒；以前未命中时回写缓存本身还要 11–29 秒。所以不写回不会让签名正式版变慢，暂不预热 Electron。

#### 后续把凭据迁到环境级

目前这些凭据仍是仓库级 Secret（`APPLE_*` 是组织级 Secret，所有仓库共用）。声明环境后作业仍能读到，只是多了审批。

在拆分测试和生产 R2 密钥之前，以下工作流不经任何审批就能读到同一对生产 R2 写密钥 `CLOUDFLARE_R2_RELEASES_AK/SK`，可以绕过 `desktop-production-release` 写生产 R2：
- `pr-desktop-preview.yml` 的每日测试包
- `desktop-signed-config.yml` 的 `channel=test` 发布
- `publish-skill-catalog.yml` 在未配置 `CLOUDFLARE_R2_SKILLS_*` 时的回退

`APPLE_SIGNING_*` 同样会被 PR 预览和签名测试包读取。下面第 1 步完成前，审批只是软门禁。

迁移由仓库管理员按以下顺序进行，不在日志、截图或工单里写任何取值：

1. **必须先闭环：拆分测试和生产 R2 密钥。**
   - 为每日测试包和测试渠道运行时配置新建只能写 `opentv/desktop/test/` 等测试前缀的 R2 令牌。
   - 为技能目录配置专用的 `CLOUDFLARE_R2_SKILLS_*`，并删除它对 `CLOUDFLARE_R2_RELEASES_*` 的回退。
   - 相应修改这三个工作流读取的 Secret 名称。
   - 这一步完成前，不要删除仓库级 `CLOUDFLARE_R2_RELEASES_*`。
2. 在 **Settings → Environments** 中为每个环境添加同名 Secret。环境级与仓库级同名时环境级优先，直接读取 Secret 的工作流不用改。`desktop-release.yml` 调用 `release-sync.yml` 时按名称显式转交 6 项 Secret；被调的 `sync` 作业声明了 `desktop-production-release`，这些名称同样解析到环境级 Secret，且环境级优先，所以也不用改。
   - `macos-signing`：`APPLE_SIGNING_CERTIFICATE_BASE64`、`APPLE_SIGNING_CERTIFICATE_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`。
   - `desktop-production-release`：`CLOUDFLARE_R2_RELEASES_AK`、`CLOUDFLARE_R2_RELEASES_SK`、`FEISHU_DESKTOP_NOTIFY_WEBHOOK`、`FEISHU_DESKTOP_NOTIFY_SECRET`、`OPENTV_MIRROR_URL`（如有）。
   - `runtime-config-stable`：
     - `OPENTV_RUNTIME_CONFIG_STABLE_KEY_PEM`、`OPENTV_RUNTIME_CONFIG_STABLE_CERT_JSON`，以及 `OPENTV_RUNTIME_CONFIG_STABLE_REVOCATIONS_JSON`（如有）；
     - 稳定渠道 `publish=true` 要写 R2，所以这个环境也要有 `CLOUDFLARE_R2_RELEASES_AK`、`CLOUDFLARE_R2_RELEASES_SK`。
3. 保留仓库级副本，用真正进入环境的运行验证。环境级 Secret 优先生效，所以以下运行在仓库级副本还在时读到的就是环境级取值。预演（`dry_run=true`）、测试档候选和测试渠道配置都不进环境，不能用来验证。
   - `macos-signing`：在 main 上触发 `desktop-candidate.yml`，参数为 `profile=release`、`sign=true`、`notarize=true`、`api_env=test`、`update_channel=none`，批准后确认签名、公证和验签都成功。这个候选不会被发布。
   - `runtime-config-stable`：在 main 上运行 `desktop-signed-config.yml`，参数为 `channel=stable`、`publish=false`，确认签名和验签成功。R2 写入在下一次稳定渠道 `publish=true` 时确认。
   - `desktop-production-release`：没有无副作用的验证方式，用下一次测试渠道预发布（如 `v0.1.4-test.N`）的非预演同步确认 R2 写入：在 main 上手动运行 `release-sync.yml`，参数为 `dry_run=false`、`notify=false`。飞书通知在下一次需要发卡的同步时确认。页面发布触发的同步总会发卡。
4. 以上都通过后，确认没有其他工作流还在用这些仓库级 Secret（`git grep -n "secrets\.<名称>" .github/workflows`），再删除仓库级副本。
5. `APPLE_*` 是组织级 Secret，要由组织管理员把本仓库移出可见范围，或者在本仓库另建仓库级副本。PR 预览和签名测试包不进审批环境，仍需读取 `APPLE_SIGNING_*`，移除前要先给它们准备好替代来源。`APPLE_TEAM_ID` 不是密钥，验签和测试渠道安装脚本都要用，保持可见。
6. 迁移完成后，再跑一次未签名候选、PR 预览和测试渠道运行时配置，确认它们仍然不需要审批，也能读到所需凭据。

用以下只读命令查找当前审批人和可见的配置名称。无权查看时请管理员核对组织授权及环境保护规则。

```sh
repo=nexu-io/opentv
gh api "repos/$repo/environments/windows-signing" --jq '.protection_rules[].reviewers[]?.reviewer | .login // .slug'
gh secret list -R "$repo"
gh secret list -R "$repo" --env windows-signing
for env in macos-signing desktop-production-release runtime-config-stable; do
  gh api "repos/$repo/environments/$env" --jq '.protection_rules[].reviewers[]?.reviewer | .login // .slug'
done
gh api "repos/$repo/actions/variables" --jq '.variables[].name'
```

## 只下载单平台测试包

在可信分支上运行以下命令。将 `test_platform` 设为 `windows`（默认）、`mac-arm64` 或 `linux`，只构建所选平台。同一个非 main 分支再次触发会取消旧候选构建，包括其他平台。main 的每次构建独立运行。

```sh
gh workflow run desktop-candidate.yml -R github.com/nexu-io/opendesign-tv --ref "$(git branch --show-current)" \
  -f profile=test -f test_platform=windows -f api_env=test
```

在 Actions 运行页下载以 `test-` 开头的产物。Windows 测试包不签名、无需审批。Mac 测试包要求 `sign=true`，使用 Developer ID 签名，跳过公证。测试档忽略 `include_mac_x64`、`include_linux` 和 `notarize`。首次启动可能出现系统拦截提示，请参阅运行摘要。

`profile` 控制打包流程，`api_env` 独立控制应用连接的环境，默认仍为 `prod`。单平台测试包不能用于发布。以下步骤使用默认的 `profile=release`。

### 测试配置与安装校验

构建测试环境包前，管理员需按 [测试端点说明](../desktop/README.md#api-environment) 配置 Actions secret `OPENTV_TEST_ENDPOINTS`。地址会打进测试包，不能含凭据。正式版不注入测试地址。

macOS 验签和测试渠道同步都需要已有的 `APPLE_TEAM_ID`。构建时按 `desktop/scripts/channel.cjs` 校验 Info.plist 和签名中的 Bundle ID。使用测试 API 或测试更新渠道时必须为 `io.opentv.desktop.candidate`，正式版必须为 `io.opentv.desktop`。

同步时将 Team ID 写入 `install.sh`。测试渠道安装脚本接受候选 ID，也兼容使用 `io.opentv.desktop` 的旧测试包。只有 SHA-256、Apple Developer ID、固定的 Team ID 和签名中的 Bundle ID 均与预期一致后，脚本才会移除隔离属性。手动测试可传 `--install-dir "$HOME/Applications" --no-launch`。使用 `--mirror` 时，需由测试人员设置 `OPENTV_TEST_MIRROR_URL` 为包含测试渠道的 HTTPS 根地址，否则使用清单中的下载地址。

飞书通知可选配 Actions secret `OPENTV_MIRROR_URL`，值为不含渠道的 HTTPS 根地址。通知按渠道追加 `stable` 或 `prerelease`、版本号和文件名。未配置时省略镜像链接。公开预览始终省略镜像链接。

## 1. 通过普通 PR 同步版本

从最新的 `main` 新建分支，安装仓库依赖后执行以下命令。

```sh
version=0.1.1
(cd desktop && npm version "$version" --no-git-tag-version --ignore-scripts) &&
  npm version "$version" --no-git-tag-version --ignore-scripts &&
  node scripts/release/sync-versions.ts
```

上面的两次 `npm version` 更新桌面端和根目录的 `package.json`、`package-lock.json`。如果这四个文件已升版，直接执行 `node scripts/release/sync-versions.ts`。脚本以 `desktop/package.json` 为准，核对两个锁文件的顶层版本和 `packages[""].version`，然后同步以下七个文件，保留依赖版本、协议版本和独立的 `integrations/dsh` 版本。

- `packages/opentv/package.json`、`packages/opentv/package-lock.json`、`packages/opentv/open-design.json`
- `.claude-plugin/plugin.json`、`.cursor-plugin/plugin.json`、`.codex-plugin/plugin.json`
- `.claude-plugin/marketplace.json`，并更新 `plugins` 中名为 `opentv` 的条目

执行 `node --test tests/release-consistency.test.ts`，检查 `git diff` 后提交到同一个 PR。OpenTV checks 的离线测试也会检查一致性。仅修改候选工作流、两份发版指南或 0.1.1 升级说明时，CI 单独运行该测试。合入 `main` 后再打包，记下提交 SHA。此时不要创建 tag。

## 2. 在 main 上打候选包

```sh
gh workflow run desktop-candidate.yml -R github.com/nexu-io/opendesign-tv --ref main -f include_mac_x64=true
```

[Desktop candidates](https://github.com/nexu-io/opendesign-tv/actions/workflows/desktop-candidate.yml) 默认启用 macOS 签名和公证，默认 `api_env=prod`。正式版必须显式启用 Intel Mac 构建。`update_channel=auto` 默认按初始 API 环境选择更新源，prod 对应 stable，test 对应 test。允许 prod 显式选 test，拒绝 test 选 stable。测试环境包用 `-f api_env=test`，仅供测试，**不要用于正式发版**。

手动构建 Apple 芯片包时，`mac_arm64_runner` 默认使用 `macos-15`，也可改选 GitHub 托管的 `macos-26`。只有这两个 GitHub 托管标签可用于正式版证明；Blacksmith 的 `blacksmith-6vcpu-macos-15` 仍可构建候选包，但不签发证明。切换后重新核对 main SHA 和 run ID，勿混用两次产物。PR 预览仍使用 `macos-15`。

正式版证明作业在检出和签名前核对实际运行环境，要求 `runner.environment` 为 `github-hosted`，因此所有公开证明都能通过 `--deny-self-hosted-runners` 校验。常驻的 `opentv-macos-arm64` Mac mini 不签发证明，拒绝签名且不写 R2 release 缓存。Intel Mac 仍使用 `macos-15-intel`，Windows 的 Certum 签名仍要求 GitHub 托管的 Windows 构建机。

正式发版需启用 `include_mac_x64`、签名、公证和 `WINDOWS_SIGNER=ssign`。只有本仓库 main 上符合上述条件且更新渠道为 stable 的 `release · prod` 手动构建才会在各打包作业内签发公开来源证明和 SBOM 证明。正式发布拒绝缺少证明的候选，历史包仍可预演。

桌面包默认提供 Pricing。[签名运行时配置](runtime-config.md) 可临时关闭入口。通道根公钥必须在构建前固定，缺省时不发起配置请求。正式发版前请核对运行标题中的 `release · prod`。各平台的冒烟测试在入口启用时从侧边栏打开 `/pricing` 并返回首页，停用时检查入口已隐藏，全程不会下单或支付。macOS 和 Windows 的截图中可查看 `*-pricing.png`。

用下面的命令找到刚触发的构建。核对 `headSha` 和运行链接，等 `conclusion` 为 `success`，复制该行的 `databaseId` 作为候选构建的 run ID。

```sh
gh run list -R github.com/nexu-io/opendesign-tv --workflow desktop-candidate.yml --branch main \
  --limit 5 --json databaseId,headSha,conclusion,url
```

### 核对候选提交并演练升级

正式草稿和自动发布都会核对候选 SHA 在 `main` 上最近一次推送的 `OpenTV checks`，以及同一候选签名作业中的 Windows 和两种 Mac 界面冒烟。跳过、失败或仍在运行都不能放行。自动发布测试版也要通过这些检查。

正式版还要在候选构建成功后，从 `main` 运行 [Desktop install check](../.github/workflows/desktop-install-check.yml)。将 `RUN_ID` 设为候选构建的 run ID，等待 Windows x64 和 macOS arm64 从上一正式版升级成功。

```sh
gh workflow run desktop-install-check.yml --ref main -f candidate_run="$RUN_ID" -f mode=restart
```

升级演练依赖 [#485](https://github.com/nexu-io/opentv/pull/485) 的 Chromium CDP 驱动。正式包禁用了 Node Inspector。若预检失败，先检查并恢复驱动，再重新演练，不要修改正式包的安全配置。

两个平台从同一个 GitHub Latest 正式版升级。每个作业核对三份基线安装包的文件名、资产 ID 和 SHA-256，正式发布时再次核对，防止同一版本下替换文件。若发布前 Latest 已切换，需使用新正式版重新演练。只测公网安装、同一提交的其他候选和重打包前的结果都无效。即使 `main` 已前移，仍可用原候选的 run ID 演练。工作流按该 ID 下载候选包，发版时按原候选 SHA 核对主干 CI。历史包仍可用 `dry_run=true` 预演组装，预演不会核对这些新增证据。

## 3. 从候选包发布或创建草稿

### 生成发布说明草稿

发布说明以合入 `main` 的 PR 为素材。在本地运行下面的命令，列出上一版本以来合入的 PR，按新功能、问题修复和内部改动分组，生成中英文发布说明草稿：

```sh
node --experimental-strip-types scripts/release/draft-notes.ts v0.1.1 --to main --out docs/release-notes/v0.1.1.md
```

上一版本默认取更早的已发布版本：正式版对比上一正式版，测试版对比上一个已发布的测试版或正式版。不带后缀的版本发到测试渠道时加 `--prerelease`，工作流按 `prerelease` 输入自动处理。可用 `--from v0.1.0` 指定。草稿只列 PR 标题。请改写成面向使用者的条目，给每条加简短的加粗开头，删去 PR 号，填写下一节的飞书摘要，最后删除开头的 `<!-- release-notes-draft -->` 标记和说明注释，再通过普通 PR 合入。

创建草稿而不直接发布时，如果没有传 `notes_path`，工作流会用同样的方法生成草稿正文，在 GitHub 上编辑后再发布。生成失败时只在运行中给出警告，草稿正文留空。正式版直接发布（`publish_and_sync=true`）必须传 `notes_path`，文件在 HTML 注释之外必须有可见正文（只有飞书摘要区块不算），任何直接发布的说明都不能带草稿标记，否则工作流在调用 GitHub 前就失败。

### 准备飞书更新摘要

发布前，在 GitHub Release 草稿正文或 `notes_path` 指向的发布说明中加入下面的区块。用 3–6 条中文短句告诉使用者这次能做什么、修复了什么。每条写在一行，最多 60 个字符，不写 PR 号、提交号、运行号或内部问题编号。保留中间单独的 `<!--` 和 `-->`，这样 GitHub 页面也会隐藏列表内容。

```markdown
<!-- feishu-summary -->
<!--
- 创作时可以在后台下载更新，退出应用时自动安装。
- 画布支持一次生成 1、2 或 4 张图片或视频。
- 修复了多个节点同时完成时部分结果丢失的问题。
-->
<!-- /feishu-summary -->
```

摘要区块缺失、没有列表项或清理后为空时，卡片提取「新功能与改进」「问题修复」中每个列表项开头的加粗文字。没有中文条目时，取 “What's new” 和 “Fixes” 中的加粗开头。纯修复版本也请填写摘要，或给每条修复加上简短的加粗开头（如 `- **修复了导出时的画幅错误。** 详情……`）。普通列表项不会自动提取。

含工程链接、Linear 域名或以 `.net`、`.space`、`.invalid` 结尾的域名（含根域名和子域名）的摘要条目会被整条跳过，其他 Markdown 链接只保留文字。超出条数或长度时，卡片会截短摘要并附上「查看完整说明」。没有可用条目时，直接链接到发布说明。

卡片在摘要下方列出推送范围（全量、统一灰度比例或 macOS 与 Windows 各自的比例）、审批人和北京时间。审批人是触发本次发布或同步的 GitHub 账号（`github.triggering_actor`），即手动发布草稿或调度工作流的人。时间是本次运行完成 R2 同步或渠道指针更新的时间，预览卡片和实际通知一致。重试或补同步显示本次操作人和本次时间，不沿用原始发布时间；预演不显示时间。只有渠道指针确实改动时才显示推送范围（预演按计划显示），回滚卡片和未改动指针的补同步不显示。

仓库 Actions 变量 `FEISHU_DESKTOP_NOTIFY_ENABLED` 设为 `true` 且已配置 Secret `FEISHU_DESKTOP_NOTIFY_WEBHOOK` 时，发布通知才会发送。机器人启用签名校验时还需 Secret `FEISHU_DESKTOP_NOTIFY_SECRET`。发布和回滚时自动通知，未改动指针的补同步不通知，手动扩量、全量及其他手动同步需另选 `notify=true`。

要预览卡片，请按第 4 节用已发布的 tag 预演 `release-sync.yml`。在运行摘要或 `desktop-release-preview` 产物的 `card.json` 中核对卡片。预演不会发送通知，下载按钮指向 GitHub，实际同步成功后指向 R2。下方 `desktop-release.yml` 的发布预演不会生成卡片。预览或重跑最新正式版时，不传比例会沿用公网更新源当前的推送比例：已全量的保持全量，灰度中的保持当前比例，只有尚未上线的新版本才按 10% 首发。

### 在 CI 内发布并同步

将 `RUN_ID` 设为成功的 main 候选运行 ID，从 main 触发。以下命令先预演，核对摘要中的提交和文件并获得发布批准后才将 `dry_run` 改为 `false`。预演不会创建 Release，也不会调用同步工作流。

```sh
gh workflow run desktop-release.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f candidate_run_id="$RUN_ID" -f tag=v0.1.1 -f publish_and_sync=true -f dry_run=true
```

正式版直接发布须追加 `-f notes_path=docs/release-notes/v0.1.1.md`，见[生成发布说明草稿](#生成发布说明草稿)。正式草稿和自动发布均要求 main 候选的两种 Mac 完成公证、Windows 通过签名校验。创建时会同时检查带 v 和不带 v 的标签及草稿，不能用另一种写法重复发布同一版本。CI 下载候选产物、校验并合并更新清单，上传全部附件后发布，再直接调用同一次运行中的 `sync` 作业。无需本地搬运安装包或手动发布。飞书通知仍受仓库开关和 Webhook 配置控制。

安装包或其他资产有任何字节变化都必须递增版本号，禁止移动已发布的 tag。补写只能恢复原始字节。

### 保留草稿供人工核对

运行下面的命令，按提示粘贴上一步的 run ID。若有已合入 `main` 的发布说明，在命令末尾追加 `-f notes_path=仓库内相对路径`。不传时草稿正文是根据合入 PR 生成的草稿，发布前须改写并删除草稿标记。只想预演时改用 `-f dry_run=true`，不会创建草稿。

```sh
printf 'Desktop candidates run ID: '
read -r RUN_ID
gh workflow run desktop-release.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f candidate_run_id="$RUN_ID" -f tag=v0.1.1 -f prerelease=false -f dry_run=false
```

等[创建草稿的工作流](https://github.com/nexu-io/opendesign-tv/actions/workflows/desktop-release.yml)成功，在 [Releases](https://github.com/nexu-io/opendesign-tv/releases) 打开草稿。核对 tag、候选构建的目标提交和发布说明。默认不构建 Linux 时，应有以下 14 个资产。

```text
OpenDesign-TV-0.1.1-mac-arm64.cdx.json
OpenDesign-TV-0.1.1-mac-x64.cdx.json
OpenDesign-TV-0.1.1-win-x64.cdx.json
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

GitHub Release 持续保留全套文件，供同步工作流下载和校验。**已安装原版 0.1.0 的用户仍从 GitHub 检查更新。0.1.1 发布时曾清理更新文件，原版 0.1.0 无法自动升级到该版本，请从 [Releases](https://github.com/nexu-io/opendesign-tv/releases/latest) 手动下载安装新版。** 从 0.1.1 起，客户端只从 R2 检查更新。

## 4. 确认发布和 R2 同步

使用 CI 自动发布时直接查看同一次运行的 `sync` 作业。若选择保留草稿，在草稿中取消勾选「Set as the latest release」，确认未勾选预发布，再点「Publish release」。发布会自动触发 [Sync desktop release](https://github.com/nexu-io/opendesign-tv/actions/workflows/release-sync.yml)。

从 0.1.4 起，请保留草稿正文中的 `<!-- opentv-upgrade … -->` 注释。它记录候选 run ID、构建次数、基线 release ID、提交和校验清单摘要。工作流会在发布前把这条记录的摘要和校验清单存入 GitHub Actions。请在工作流产物保留期内完成放量，记录过期或被删除会阻止推进。首次同步和后续灰度放量会在写入渠道指针前复核候选、标签、清单和当前 GitHub Latest 的升级结果。如果 Latest 在草稿创建后切换或基线安装包被重新上传，用同一候选 run ID 从新基线重新演练，再重试该 tag 的同步。若只更新了 R2 的 latest.json，重试时仍会复核升级结果，直到 GitHub Latest 同步完成。无需重建候选或修改注释。首次补传非最新正式版时也要验证构建记录，但不要求从较新版本降级演练。已有不可覆盖的版本校验清单时，补齐缺失文件可按该清单核对。

确认对应 tag 的运行成功，并在摘要中核对 R2 已更新。正式版文件位于 `stable/0.1.1/`。全量同步还会更新 `stable/latest.json`、两个更新源 `stable/latest-mac.yml` 和 `stable/latest.yml`，以及 `stable/latest/` 下的三个固定下载地址。

正式版和测试版分别在 R2 的 `opentv/desktop/stable/<版本号>/` 和 `opentv/desktop/test/<版本号>/` 保留全套文件，包括更新清单、Mac ZIP、所有 blockmap 和 `SHA256SUMS.txt`。工作流逐个核对版本文件的公网响应和大小，完成本次 R2 写入并通过第 5 节的回读门禁后，将安装包的 SHA-256 写入 GitHub Release 正文末尾（已有校验段落会更新）。核对 GitHub 上的安装包、更新清单、ZIP、blockmap、校验清单和各平台的 `.cdx.json` 都在。

### 验证安装包来源和 SBOM

从 0.1.4 起，所有正式版证明都由 GitHub 托管运行器签发。以下命令同时限定签发工作流、来源分支并拒绝自建运行器签发的证明。0.1.3 及之前的 Apple 芯片包证明可能来自 Blacksmith，验证这些版本时去掉 `--deny-self-hosted-runners`。下载对应平台的安装包和 `.cdx.json`，在下载目录执行以下命令。将示例文件名换成实际版本，核对输出中的提交 SHA 与候选一致。Mac 更新 ZIP 也可按相同方法验证。仓库改名前签发的证明（0.1.3 之前的版本）记录的是旧名 `nexu-io/opendesign-tv`，验证这些版本时把 `repo` 换成旧名。

```sh
repo=nexu-io/opentv
installer=OpenDesign-TV-0.1.4-mac-arm64.dmg
sbom=OpenDesign-TV-0.1.4-mac-arm64.cdx.json
gh attestation verify "$installer" -R "$repo" --signer-workflow "$repo/.github/workflows/desktop-candidate.yml" --source-ref refs/heads/main --deny-self-hosted-runners
gh attestation verify "$sbom" -R "$repo" --signer-workflow "$repo/.github/workflows/desktop-candidate.yml" --source-ref refs/heads/main --deny-self-hosted-runners
gh attestation verify "$installer" -R "$repo" --signer-workflow "$repo/.github/workflows/desktop-candidate.yml" --source-ref refs/heads/main --deny-self-hosted-runners --predicate-type https://cyclonedx.org/bom
```

CycloneDX 1.6 清单记录构建输入，包含根目录和 desktop 锁文件中的开发、运行时和跨平台可选依赖，以及 `.media/SOURCES.txt` 中 FFmpeg、OpenH264 和 zlib 的源码版本与摘要。Mac 清单另含 `desktop/scripts/build-h3.mjs` 固定的 `antirez/h3.c` 源码版本与摘要。每个组件带许可证和 `scope`（随包为 `required`，仅构建用或不属于目标系统和架构的原生包为 `excluded`），`dependencies` 记录锁文件解析出的依赖关系，包括已安装的 peer 依赖。`serialNumber` 是由清单内容生成的 UUIDv5，同样的输入得到同样的编号。它没有枚举操作系统和编译器的全部组件。

自动同步缺少 R2 配置或未确认写入成功时会报错，不清理附件、不发通知。此时 GitHub Release 已发布，修复配置后单独重试同步。手动补写缺配置时仍可跳过 R2，此时只能预览卡片，不更新正文、不发卡。同步不再提供删除附件的开关。

### 预演、重跑与补写

先用以下命令预演，在运行摘要核对从 R2 补取的文件和两份更新清单。重跑最新正式版且不传比例时，同步沿用公网更新源当前的比例（已全量的仍全量，灰度中的保持原比例），不会退回 10%。要改比例时显式传 `staging_percentage`，或按第 8 节用 `feeds_only`。预演不会写入 R2、修改 Release 或发送通知。确认后将 `dry_run` 改为 `false` 重跑。

```sh
gh workflow run release-sync.yml -R github.com/nexu-io/opendesign-tv --ref main \
  -f tag=v0.1.1 -f dry_run=true -f notify=false
```

历史版本曾清理附件，仍可重跑。工作流从 GitHub 读取仍在的附件，从 R2 对应版本目录补取缺少的校验清单和更新文件，并按 `SHA256SUMS.txt` 校验全套文件。若版本目录缺少所需文件或校验失败，先查明原因并从原候选构建恢复缺失文件。补写历史版本不会把较新的渠道指针退回。

## 5. 从公网验证更新源和下载地址

完整同步写入 R2 后，`Verify public feeds, downloads and ZIP ranges` 自动执行以下检查。每次请求限时 15 秒，只对失败的地址按 5、15、45、90、150 秒退避重试。清单还要与本次写入的文件逐字节一致，固定地址的大小必须与发布清单一致。失败会阻断 GitHub Release 正文校验值更新和实际发卡，仍可查看未签名预览。此时已发布的 Release 和已写入的 R2 文件仍然存在。

补写历史版本且未移动渠道指针时，不检查渠道入口，仍验证该版本的 ZIP 分块响应。早期只有安装包的测试版无需清单和 ZIP，例如 `0.1.0-test.2` 固定地址应返回清单中的原始文件名 `OpenTV-0.1.0-mac-arm64.dmg` 和对应大小。预演不运行此门禁。灰度首发和调整比例期间只回读两份更新清单和对应的 ZIP，固定地址仍指向上一全量版。全量放开和回滚时均核验清单、ZIP 和固定地址。

手动排查时在同一终端中依次执行。两份清单都应返回 HTTP 200 和 `Cache-Control: no-cache`。核对 `version` 为 `0.1.1`，每个 `url` 和顶层 `path` 都以 `0.1.1/` 开头。Mac 清单应先列 x64 ZIP，再列 arm64 ZIP。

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

### 在内网单独核对镜像

外部服务异步同步镜像，文件可能晚于公网出现。GitHub 托管 runner 不访问内网，镜像状态不影响 GitHub 正文更新和飞书通知。请镜像维护人确认同步来源和周期，在能解析内网域名的可信机器上复核。

从目标 tag 的 `desktop-release-preview` 产物取得 `latest.json`，核对 tag、渠道和版本。通过本机受保护配置提供 `OPENTV_MIRROR_URL`（不含渠道的 HTTPS 根地址），不要在公开日志中输出地址。执行以下只读命令。

```sh
node scripts/release/verify-mirror.ts /path/to/latest.json
```

脚本按渠道追加 `stable` 或 `prerelease`、版本和清单中的安装包文件名。每个地址只发一次 HEAD，检查 HTTP 200、`Content-Length` 和可用的 `X-Mirror-SHA256`。未配置地址会提示跳过，网络失败、404 或内容不符会逐项告警。等待镜像同步完成后单独复查，无需重跑发布。

## 6. 在 Mac 上验证自动升级

将已签名、版本号低于目标版本且使用 R2 的正式包放到「应用程序」目录。按 ⌘Q 完全退出后，联网重新打开。原版 0.1.0 需先手动升级，无法用于这项验证。

客户端从 R2 后台下载。打开项目并编辑画布，记下改动。看到更新就绪的静音通知后忽略它，按 ⌘Q 完全退出（仅关闭窗口不会退出）。等安装完成后重新打开，在「关于」中核对版本，再回到原画布确认改动已保存。

未授权通知时，后台更新就绪后，打开应用菜单，确认「重启以安装」和目标版本只出现一次。也可用「检查更新」确认已就绪，选择「稍后」再退出。若没有发现更新，核对当前版本、正式包标识、对应更新源和 ZIP 是否可访问。

## 7. 签名测试渠道和更新兼容性

在 main 上用 `profile=release`、`include_mac_x64=true`、`update_channel=test` 构建两次递增版本，例如 `0.1.3-test.1` 和 `0.1.3-test.2`。按第 3 节设置 `prerelease=true`。保留 macOS 签名公证和 Windows 发布者验证。测试渠道使用独立的 Electron 用户目录、更新缓存和更新源。应用安装位置和项目目录仍可能共用，请在专用设备或虚拟机上验证。API 环境单独用 `api_env` 指定。切换 API 环境不会切换更新源。单平台测试档和未签名 Windows、macOS 包关闭自动更新。

迁移域名、目录、签名或文件格式时，旧源至少双写两个正式版本，仍有用户依赖时继续保留。发布组装和同步均检查 0.1.1 的清单契约。更改契约前用上一正式版的签名包验证两种 Mac 架构和 Windows NSIS。记录升级前后版本、安装包大小、实际传输字节和项目重新打开结果。首次改用 store-asar 可能增加下载量，连续验证两个采用新格式的版本。

## 8. 分批推送、最低版本与回滚

1. 正式版默认从 10% 开始推送：通过第 3 节的自动发布（`publish_and_sync=true`）、在 GitHub 手动发布草稿，或手动同步最新正式版时，只要没有传比例，就按 10% 灰度首发。手动指定的比例照旧生效，例如首发就指定 `mac_percentage=10`、`windows_percentage=0`，或传 `staging_percentage=100` 直接全量。测试渠道、候选包、补写旧版本和 `feeds_only`、回滚不受默认值影响。在 GitHub 手动发布草稿时，取消勾选 “Set as the latest release”。如果误勾了，自动同步会在写入 R2 前失败（GitHub Latest 已指向新版本，不能灰度）。要恢复到 10% 灰度，先把 Latest 切回上一正式版，再不传比例重跑同步：

   ```sh
   gh release edit v0.1.2 -R github.com/nexu-io/opendesign-tv --latest
   gh workflow run release-sync.yml -R github.com/nexu-io/opendesign-tv --ref main \
     -f tag=v0.1.3 -f dry_run=false -f notify=true
   ```

   决定直接全量时，改为在重跑命令中加 `-f staging_percentage=100`。灰度期间只更新两个根清单和 `rollout.json`。GitHub Latest、`latest.json` 和固定下载地址保留上一正式版。每个系统只有一份更新清单，设为 0% 时该系统的旧客户端也暂时无法自动升到上一正式版，请缩短灰度窗口。
2. 在 `release-sync.yml` 使用 `feeds_only=true`、`tag=v0.1.3`。先按默认 `dry_run=true` 预览，再经批准执行。可以分别传 `mac_percentage=50`、`windows_percentage=0`，或用统一的 `staging_percentage=50`。观察下载失败、安装确认和崩溃情况，按下文红线逐档扩量。扩量和全量都通过这一步完成：例如传 `staging_percentage=25`、`50`，最后传 `staging_percentage=100`（或两个平台都传 100），需要通知时加 `notify=true`。全量才切换下载入口，正式渠道会移动并回读 GitHub Latest。重复第 5 节公网核验。
3. 仅全量时可以传 `min_version=0.1.3`，不得高于目标版本。灰度和最低版本互斥。紧急强升见下方[紧急强升](#紧急强升)，未传比例却传了 `min_version` 时，同步会在写入任何文件前失败并给出提示。以当前全量 tag 再跑一次即可单独调整，留空继承，`clear` 清除。低于门槛且支持此策略的客户端提供手动下载和重试。安排长时间生成任务并编辑画布，确认生成和 Agent 轮次运行时仍能查看或取消任务，空闲后提示保存并重启。模拟服务失联，确认可以退出，Esc 不会触发下载。在点击重启前断网或撤回更新，确认窗口仍可用、服务仍运行，恢复后可以重试。早期客户端无法追溯支持新策略。
4. 回滚时不传 tag 或百分比。传 `from_version=0.1.3`（必须精确匹配当前 latest.json）和 `rollback_to=0.1.2`。撤回尚未全量的灰度时两者都填当前全量版本。回滚会验证历史文件、撤销问题版本、恢复根清单和下载入口，并在已配置通知时发送红色卡片。测试渠道加 `pointer_channel=test`，不会移动 GitHub Latest。已升级用户需要更高版本的修复包。
5. R2 与 GitHub 无跨服务事务。若中途失败，核对当前 latest.json，按实际值重新填写 from_version 并重试，检查两份清单、GitHub Latest 和固定下载地址。每季度及发版前在测试渠道演练下载后撤回、过期通知点击和退出安装，再用新版本向前恢复。在发版记录中附工作流链接、版本和平台验证结果。

### 紧急强升

`desktop-release.yml` 和被它调用的同步都没有 `min_version` 输入，强升统一用 `release-sync.yml` 的 `feeds_only` 一步完成全量并设置最低版本。以 `v0.1.4` 强制旧于 `0.1.3` 的客户端升级为例：

1. 新版本还没发布时，先按第 3 节正常发布。紧急情况下建议在发布命令中加 `-f staging_percentage=100` 直接全量。不加也可以，下一步会把默认的 10% 灰度一次推到全量。版本已经在灰度中或已全量时跳过这一步。
2. 先预演，核对摘要中的两份更新清单带有 `minVersion` 且没有 `stagingPercentage`：

   ```sh
   gh workflow run release-sync.yml -R github.com/nexu-io/opendesign-tv --ref main \
     -f feeds_only=true -f pointer_channel=stable -f tag=v0.1.4 \
     -f staging_percentage=100 -f min_version=0.1.3 -f dry_run=true
   ```

3. 经批准后把 `dry_run=true` 改为 `dry_run=false`、加 `-f notify=true` 再执行一次，并重复第 5 节公网核验。

### 灰度观察和回滚红线

这是人工验收门槛。发布前确认首次同步的清单确实带有预期比例。正式版未传比例时默认 10% 首发，传 `staging_percentage=100` 时全量同步。事后调低比例不能保证已下载的包全部失效，撤回需执行回滚。比例仅约束自动更新，官网直装另计。

按 [Tracert 事件口径](TRACKING.md#47-桌面启动与会话健康) 筛选生产环境、`surface=desktop`，按 `release_channel × platform × arch` 分组，同组对比上一稳定版相同观察时长。正式放量只看 `stable`。下载和安装按 `target_version` 归属，启动和会话按 `current_version` 归属，排除 `unknown` 并单列缺失量。设备数按匿名 `identity.device_id` 去重。每档记录时间、版本、比例、分母、失败设备数和结论。

| 指标 | 分子与分母 | 暂停扩量并评估回滚的红线 |
| --- | --- | --- |
| 启动成功率 | `desktop_launch_finished` 成功数 / 全部终态，另看成功样本 `duration_ms` P95 和失败阶段 | 失败率 > 1% |
| 无崩溃会话率 | 1 − `crashed` 会话数 / 全部 `desktop_session_ended` 会话数。另算 1 − 崩溃设备数 / 有会话终态的设备数 | 无崩溃会话率 < 99.0% 或较上版下降 ≥ 0.5 个百分点 |
| 下载成功率 | `desktop_update_download_finished` 成功数 / 全部下载终态，按差分和全量拆看 | 失败率 > 5% |
| 安装确认成功率 | `desktop_update_install_finished` 成功数 / 全部确认终态，失败含 `not_applied`，按 `install_mode` 拆看 | 失败率 > 3% |

1. 建议按 **10% → 25% → 50% → 100%** 推进。每档至少观察 24 小时，每个适用分组每项至少 100 个终态且覆盖 20 台设备，全部低于风险阈值、无新增 P0/P1 崩溃指纹后才推进。全量后再观察 24 小时。只提供手动下载的平台不计算自动更新指标。
2. **任一组触线且该项受影响设备 ≥ 5 台**，立即停止扩量，核对上一可信版本，按上节预演并在获批后用 `rollback_to` 恢复指针，复核第 5 步。P0 数据丢失、安全或鉴权事故不受样本限制。已升级设备需更高版本修复。
3. 样本不足、触线但不足 5 台、异常退出激增、采集断流或发现新 P1 时维持当前档，补真机复现并交发布负责人决定。按目标版本并列查看 `install_started`、确认终态数和差额。尚未重启、撤回授权、旧客户端漏报均可能造成差额，不能把差额视为成功或直接记为失败。会话同样依赖再次启动，`abnormal` 需单列。崩溃上报接通前不可把缺失转储当作稳定性达标。
4. 首个含此修复的版本无法补齐旧版发起下载时缺失的数据，尤其是安装失败后仍运行旧代码的设备。首次灰度需并行核对签名包升级样本和用户反馈，待来源版本也包含修复后再用完整漏斗作比较。

## 发版后复盘

发生回滚、停止扩量、触发灰度红线、热修复或对外出错时，按 [发版复盘](postmortems/README.md) 的要求，用[复盘模板](postmortems/TEMPLATE.md)在恢复后 3 个工作日内写复盘，并把防复发措施落到测试、CI 或发版脚本的门禁上。

## 常见故障处理手册

保留失败步骤名、run ID、候选 SHA、tag、渠道和失败文件名。先确认失败发生在发布前还是发布后，避免重复发布、覆盖 tag 或重复通知。

### Windows 等待审批、签名超时或二次验证失效

1. 若作业停在等待部署审批，检查 `windows-signing` 的分支限制、审批人和同组签名队列。请当班审批人核对 main SHA 后批准。已超时或被拒时先查明原因，再对获批提交重跑候选，确认新运行仍是目标 SHA。
2. 若已进入 `Sign Windows app, uninstaller and NSIS installer`，单次 `ssign` 超时为 180 秒。检查 Certum 服务和时间戳服务状态、账户权限、证书状态和时钟。让凭据管理员核对 `CERTUM_EMAIL` 和 `CERTUM_OTP`。后者是 TOTP 种子或带算法、位数、周期的完整 URI，不要填一次性验证码。二次验证已重绑时，由管理员按审批流程更新环境 Secret。不要在失败后连续尝试登录。
3. 检查 `Remove Certum session cache`，清理失败按凭据事件处理。不要导出会话文件或登录响应。重新运行后要求安装包和安装目录的 EXE、DLL 全部通过验签，勿关闭签名绕过故障。

### macOS 公证被拒

在失败架构的 `Diagnose rejected macOS submission` 步骤查同一提交 ID 的 `notarytool log` 摘要，按 `statusSummary` 和 `issues` 中的路径、严重度、消息定位出错组件。若没有摘要，请获授权的 Mac 操作员用该任务的 submission ID 和已有钥匙串配置查询，不要按文件名猜另一架构的记录。

```sh
xcrun notarytool log "$SUBMISSION_ID" --keychain-profile "$PROFILE" |
  jq '{status, statusSummary, issues: [.issues[]? | {path, message, severity}]}'
```

针对出错二进制检查 Developer ID 信任链、时间戳、强化运行时和 entitlements。修复后重新构建、公证，确认 `xcrun stapler validate` 成功且 Gatekeeper 返回 `Notarized Developer ID`。若仅装订失败，先核对 Apple 已接受同一提交，再排查票据传播和网络。

### R2 同步、回读或镜像失败

- 上传失败时查桶、S3 端点、凭据作用域和失败对象。出现 ETag 冲突或拒绝覆盖时，先比对当前 `latest.json`、GitHub 资产摘要和目标版本，排除并发修改或同版本内容变化。同一版本只允许补回原始字节，内容有变更时须升版。
- 公网回读失败时用第 5 节排查 CDN 旧缓存、错误的响应头和 Range 失效。若仅内网检查告警，由维护人核实内网 DNS、镜像来源和同步记录，必要时按镜像服务流程补同步。仅镜像异常时跳过下面的发布重试。
- 普通发布用第 4 节的原 tag 和相同分批比例预演，确认后单独重跑同步，先保持 `notify=false`。调整比例、全量放开或回滚中断时按第 8 节核对指针并重试原操作。已有相同文件会复用，缺失文件按对象补写。核对门禁及 GitHub 附件，确认未发卡且需要通知时再显式启用通知。

### GitHub 正文更新或历史版本清理中断

当前流程保留全部附件。若历史版本曾清理中断，先查 Release 正文的安装包 SHA-256 和剩余附件。按第 4 节预演，确认历史缺件均可从 R2 取回且校验通过。若 Release 已变更、不可修改或缺件校验失败，先核对原候选产物和权限。修复后以同一 tag 和原分批比例重跑同步，保持 `notify=false`，检查正文没有重复校验段落，勿手动删除附件。

若已影响用户，暂停推广，按第 8 节预演并申请批准。对外说明受影响版本、平台、已核实的症状、可用的安装途径和下一次状态更新时间。已升级用户需等待更高版本修复，避免承诺自动降级。

## 只读检查 Developer ID 中间证书

[Apple 证书列表](https://www.apple.com/certificateauthority/)列出的 Developer ID G1 将于 **2027-02-01 22:12:15 UTC** 到期。请证书保管人在可信 Mac 上，使用与 `APPLE_SIGNING_CERTIFICATE_BASE64` 对应的原始签名证书包。GitHub 只能列出 Secret 元数据，无法从 Secret 名称或更新时间判断颁发者。

将 `P12` 指向保管人已有的本地文件，按提示交互输入密码。以下管道只读取公开叶证书信息，不导入钥匙串、不输出私钥、不签名、不修改 CI。若有多个身份，需逐个核对实际签名身份，不能只看首张证书。

```sh
openssl pkcs12 -in "$P12" -clcerts -nokeys |
  openssl x509 -noout -nameopt RFC2253 -subject -issuer -dates -fingerprint -sha256
```

若 OpenSSL 3 提示旧加密算法不受支持，可在上述命令的 `openssl pkcs12` 后加 `-legacy` 读取旧版钥匙串导出的文件，保留 `-nokeys`。

确认叶证书的 Subject 是目标团队的 `Developer ID Application`，并与当前 CI 签名身份的指纹核对。看 **issuer** 中的 `CN=Developer ID Certification Authority` 与 `OU=G2`。旧链的 issuer 为 `OU=Apple Certification Authority`。叶证书自身的 OU 是团队标识。若来源无法对应、证书过期、读取报错或未确认 G2，交由证书管理员复核并在旧中间证书到期前安排轮换和两个架构的签名、公证、安装验证。巡检只记录结论和到期时间。
