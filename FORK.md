# Sotto 个人自托管版

本分支从 `affromero/Sotto` 的 `514f43d6` 起维护，沿用上游许可。自用部署请遵守 [LICENSE](LICENSE)。

## 定制范围

- 首页按语言对显示当前等级、已通过课时和继续入口，展开后可查看历史、材料与设置。要建立系列，按 `系列名 #1 · 标题.txt` 命名单份材料，每节单独分析后，从学习地图选择教学重点生成完整练习。目录按数字序号排序，相同课程、系列和编号只展示最近一次可用的完整练习。历史仍保留在练习页，正课和测级结果不变。
- 材料分析时，模型可能抄对德语引文却算错字符或 UTF-8 字节位置。只对指定文本块中完整且唯一的引文重算位置，再按原流程验证来源、覆盖范围和原文。已保存的引文仍严格核对。

- `apps/web/Dockerfile` 和 `Dockerfile.workers-base` 固定 Codex CLI 0.177.4。0.160.0 无法列出 Astra。容器默认使用 `CODEX_MODEL=gpt-6.3-astra` 和 `CODEX_MODEL_REASONING_EFFORT=medium`，已保存的选择优先。订阅仍由 credential-sync 同步。
- `apps/web/src/lib/codex-client.ts` 为原始 PDF 页面保留独立 HTTP 请求、实际版本头和完整图片。Sidedoor 0.8.1 支持 0.160.0 及以上版本，回归测试覆盖 0.160.0 和 0.177.4。升级 CLI 时同步更新测试和镜像检查，并用扫描件实测。
- `apps/web/src/lib/providers/shared/gemini-speech.ts` 直接调用 Google，注册名为 `google`。在设置的语音 BYOK 中保存一次 Google API 密钥，转写和朗读共享此凭据，文字生成可以继续使用 Codex。凭据通过 Sidedoor 校验、授权和计量。语音注册表、音色目录、请求校验和共享显示名称同时接入 Gemini。
- 设置页的 Speech selection → Reading engine 可选 Gemini 或 Qwen，个人版仍默认 Gemini。首次选择 Qwen 时推荐许南川（Xu Nanchuan），保留用户保存的音色。北京站 [Qwen Audio 3.1 TTS Flash](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-http-api) 使用原生 `rate` 和德语提示 `language_hints: ["de"]`，可选 4 个[多语音色](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-voice-list)。原有 Lenn 等 8 个[音色](https://help.aliyun.com/zh/model-studio/qwen-tts-voice-list)继续使用 Qwen3 TTS Flash。模型随音色保存。主讲人使用个人音色，对话另配不同声音。新合成按个人选择路由，已生成音频和已固定的节目配置保留。转写继续使用原配置。
- 在 Qwen speech speed 中选择新生成语音的速度，默认 0.85×。A1 到 C2 是手动选档建议，依次为 0.75、0.80、0.85、0.90、0.95 和 1.00 倍。课程和节目播放器的临时倍速会叠加，试听时可设为 1×。已生成的音频不重做。个人音色预设用原来的 `qwen:HOST` 保存，非默认档在音色标识后加 `@倍速`，只向模型发送音色名。回滚到只支持音色选择的上一版前，先将 Qwen 用户保存为原有音色（如 Lenn）和 0.85×，以便旧版识别原音色。
- [Qwen3 TTS Flash HTTP 接口](https://help.aliyun.com/zh/model-studio/qwen-tts-api)未提供语速参数，阿里云[下线公告](https://help.aliyun.com/zh/model-studio/model-depreciation)已将 Instruct 版列为下线，并计划于 2027 年 3 月 1 日下线 Flash。仅对 Qwen3 的 8 个音色在合成后用 FFmpeg `atempo` 保持音高，1× 直接返回原 WAV。按实际输出统计时长，速度纳入备课语音指纹和词汇缓存标识。
- 仅在服务器 `.env` 设置北京站 `DASHSCOPE_API_KEY`，可选 `DASHSCOPE_WORKSPACE_ID`。重建 web 和 workers 后生效。缺少密钥时禁用 Qwen，不切换到其他服务。Qwen 每段最多 600 字符，按模型使用独立 Redis 滑动窗口，[北京站上限](https://www.alibabacloud.com/help/en/model-studio/rate-limit)为每分钟 180 次，429 最多重试 3 次，遵循 Retry-After。按阿里云账单结算。回滚到不支持 Qwen 的版本前先在设置中将使用 Qwen 的用户切回 Gemini。
- 默认模型为 `gemini-transcribe-1` 和 `gemini-3.8-flash-tts`。可在 web 和 workers 的环境中设置 `GEMINI_STT_MODEL`、`GEMINI_TTS_MODEL`，重建容器后重新选择模型。替代模型需支持相同的音频转写时间戳或 WAV 输出协议。静音返回 STOP 且无内容时得到空转写。WebM 和 M4A 通过 FFmpeg 转成 FLAC。已停止定时拉取模型价格，费用以服务商账单为准。
- 阅读题在局部修正前先核对文章和解析。仅保留同时通过盲审与教学审查的题目，整套修正后再次审查。遇到部分盲审拒绝时，第一轮会增加教学审查调用，生成仍限两轮。
- Gemini 朗读共用原有的 Redis 凭据并发控制，每个凭据同时合成一段。使用同一 Redis 的所有进程和密钥按模型共享滑动窗口，每 60 秒最多发出 8 次请求，给个人项目的 10 RPM 限额留出余量。收到 429 后持有并发名额，按 8、16、32 秒和服务端要求的较长时间退避，受单次合成 105 秒总时限约束。转写不参与朗读限流。
- 本项目朗读限额为 100 次/日，按美国太平洋时间零点重置。Redis 按模型和当地日期累计发送尝试（含重试）。备课入队前检查余量，听力按 20 次估算，口语示范按 4 次估算，延期生成的听力和无需重做的部分不计入。余量不足时提示稍后再试。这是预检，无法预留 Google 额度或统计部署前、其他应用和独立 Redis 的用量。
- 上游自托管 workers 镜像没有健康检查。`apps/web/scripts/check-worker.cjs` 使用配置的 Redis 查询内容提取、音频生成和口语评分队列，三个队列都要有 worker。此检查反映队列注册状态，单实例部署还应实测作业执行。
- `.github/workflows/fork-arm64.yml` 在本 fork 的 main 和 `sync/**` 分支运行。两个原生 ARM64 作业执行镜像冒烟测试，仅 main 登录并推送以完整提交 SHA 标记的 GHCR 镜像，并短期保存同一次构建的压缩包。上游生产部署、OSS 发布、桌面发布、下载检查和 TUI 发布已在 fork 的 Actions 设置中停用。新建 fork 时需要重新停用这些流程。

## 2026-12-21 升级注意事项

- 个人版继续用镜像内的 CLI 和原安装目录的 credential-sync。保留现有 Compose、同步脚本、`SOTTO_CREDENTIAL_SYNC_DIR` 和 CLI 主目录卷，不要用上游自托管模板或安装器覆盖。仓库中的 `scripts/agent/sync-cli-credentials.sh` 保留同步功能。上游的新模板已移除这些挂载。不要设置 `SIDEDOOR_CLI_BRIDGE_SOCKET` 或 `SIDEDOOR_CLI_BRIDGE_URL`，否则直接调用会改走宿主机桥接，凭据重载也会停用。检查 web 和 workers 的 `init: true`，确保子进程退出后得到回收。
- 升级前暂停写入并排空作业，先在备份副本上验证 `20261215010000_course_notes_only_class`。它新增默认 false 的 `CourseClass.courseNotesOnly`，并把该字段纳入音频冻结保护。部署时先用新 workers 镜像运行 `npx --no-install prisma migrate deploy --config=/app/prisma.config.ts`，再启动新版服务。没有自动降级脚本。旧版无法识别笔记专属课，新建此类课后直接删除列会丢失标记。回滚前核对新增数据，优先保留备份并在独立库演练恢复。
- 不再拉取 PriceToken 价格或定期写入快照，旧定价任务只确认完成。历史快照保留，管理员价格接口返回空列表。

## 同步上游

1. 在干净的工作树执行 `git fetch origin main`、`git fetch upstream`、`git switch -c sync/upstream-YYYYMMDD --no-track origin/main`、`git merge upstream/main`，随后执行 `git submodule update --init --recursive`。
2. 解决冲突时检查 CLI 版本和 PDF 启动参数、语音注册表、凭据绑定、镜像运行依赖和新增工作流。先检查外部部署和发布权限。按上游说明评估数据库变更，发生冲突时运行相关测试后再完成合并。
3. 执行 `git push -u origin HEAD`，在 RunzhouLi/Sotto 内创建以 main 为目标的 PR，检查 CI 和两项 ARM64 冒烟测试。获得授权合并后，确认 main 上同一 SHA 的 CI、适用检查和两个 Fork ARM64 作业成功。只使用对应 SHA 的镜像。
4. 每周同步和手动升级都要执行以下备份、验证和清理步骤。部署前将两个 Compose 文件、权限为 600 的 `.env` 和 PostgreSQL 备份到同一独立目录。核对备份中 `SOTTO_IMAGE_TAG` 是当前 web 和 workers 的完整旧 SHA。验证通过前保留镜像和卷，检查磁盘余量。如果上游有迁移，单独复核迁移和恢复方案。
5. 在安装目录让 web、workers 指向 `ghcr.io/runzhouli/sotto-web` 和 `ghcr.io/runzhouli/sotto-workers`，以 `SOTTO_IMAGE_TAG` 指定完整 SHA。保留原有网络、资源限制和 credential-sync。执行 `docker compose config -q` 和 `docker compose pull web workers`。私有包需要只读包权限。没有包权限时从对应 Actions 运行下载两个镜像归档，分别执行 `sha256sum -c web.sha256`、`sha256sum -c workers.sha256` 和 `zstd -dc ROLE.tar.zst | docker load`，将 ROLE 换成 web 或 workers。核对镜像的架构和 revision 标签。
6. 执行 `docker compose up -d --no-deps --wait web workers`。检查五个服务健康、匿名请求受限、两端 CLI 版本、ApiUsageLog 中的模型、英德语音往返和独立测试环境的 PDF 建课。不要提交学习者的测级答案。
7. 仅在第 6 步全部通过后，从本次部署的提交复制 `scripts/fork/finish_deploy.py` 到服务器安装目录。在该目录将 `NEW_SHA` 设为已验证的完整 SHA，`BACKUP` 设为本次升级前的备份目录。先预览，再执行清理。

   ```sh
   python3 finish_deploy.py --verified "$NEW_SHA" --backup "$BACKUP"
   python3 finish_deploy.py --verified "$NEW_SHA" --backup "$BACKUP" --apply
   docker system df
   ```

   脚本检查两个容器的版本和健康状态、备份中的旧 SHA 及 GHCR 上的两个旧镜像清单。检查失败时先保留镜像，恢复拉取权限或修复备份后再执行。只删除 `ghcr.io/runzhouli` 和 `ghcr.io/affromero` 下没有任何容器引用的 `sotto-web`、`sotto-workers` 标签。停用的容器也受保护。禁止全局镜像和缓存清理。

   拉取 GHCR 镜像不产生本地构建缓存。如需本机构建，首次执行 `docker buildx create --name sotto-fork --driver docker-container`，构建时指定 `--builder sotto-fork`。脚本只清理此专用构建器的未使用缓存，跳过共享的默认构建器。

## 回滚个人版

在安装目录执行。将 `BACKUP` 设为升级前的备份目录，核对两个镜像的旧 SHA。先从 GHCR 拉回旧版本，成功后再恢复配置和此前的语音设置。若涉及数据库变更，先按复核过的恢复方案处理。

```sh
set -eu
OLD_SHA=$(sed -n 's/^SOTTO_IMAGE_TAG=//p' "$BACKUP/.env")
test "${#OLD_SHA}" -eq 40
docker pull "ghcr.io/runzhouli/sotto-web:$OLD_SHA"
docker pull "ghcr.io/runzhouli/sotto-workers:$OLD_SHA"
cp "$BACKUP/docker-compose.yml" "$BACKUP/docker-compose.override.yml" .
install -m 600 "$BACKUP/.env" .env
export SOTTO_IMAGE_TAG="$OLD_SHA"
docker compose config -q
docker compose up -d --no-deps --wait web workers
```

按之前的服务清单重建所需的语音服务，重复第 6 步验证。没有数据库变更时无需恢复数据库。需要恢复时先停止写入并将备份还原到独立库核验，防止覆盖后续学习记录。

## 可独立贡献给上游的部分

建议分开讨论 Codex PDF 兼容性及回归测试、Gemini 语音提供方和容器健康检查。个人模型默认值、镜像命名空间和部署安排留在 fork。
