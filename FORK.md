# Sotto 个人自托管版

本分支从 `affromero/Sotto` 的 `514f43d6` 起维护，沿用上游许可。自用部署请遵守 [LICENSE](LICENSE)。

## 定制范围

- `apps/web/Dockerfile` 和 `Dockerfile.workers-base` 固定 Codex CLI 0.177.4。0.160.0 无法列出 Astra。容器默认使用 `CODEX_MODEL=gpt-6.3-astra` 和 `CODEX_MODEL_REASONING_EFFORT=medium`，已保存的选择优先。订阅仍由 credential-sync 同步。
- `apps/web/src/lib/codex-client.ts` 为原始 PDF 页面保留独立 HTTP 请求、实际版本头和完整图片。已接受的版本为 0.160.0 和 0.177.4。升级 CLI 时同步更新测试和镜像检查，并用扫描件实测。
- `apps/web/src/lib/providers/shared/gemini-speech.ts` 直接调用 Google，注册名为 `google`。在设置的语音 BYOK 中保存一次 Google API 密钥，转写和朗读共享此凭据，文字生成可以继续使用 Codex。凭据通过 Sidedoor 校验、授权和计量。语音注册表、音色目录、请求校验和共享显示名称同时接入 Gemini。
- 默认模型为 `gemini-transcribe-1` 和 `gemini-3.8-flash-tts`。可在 web 和 workers 的环境中设置 `GEMINI_STT_MODEL`、`GEMINI_TTS_MODEL`，重建容器后重新选择模型。替代模型需支持相同的音频转写时间戳或 WAV 输出协议。静音返回 STOP 且无内容时得到空转写。WebM 和 M4A 通过 FFmpeg 转成 FLAC。内置成本表没有 Gemini 价格，费用以 Google 账单为准。
- 阅读题在局部修正前先核对文章和解析。仅保留同时通过盲审与教学审查的题目，整套修正后再次审查。遇到部分盲审拒绝时，第一轮会增加教学审查调用，生成仍限两轮。
- Gemini 朗读共用原有的 Redis 凭据并发控制，每个凭据同时合成一段。使用同一 Redis 的所有进程和密钥按模型共享滑动窗口，每 60 秒最多发出 8 次请求，给个人项目的 10 RPM 限额留出余量。收到 429 后持有并发名额，按 8、16、32 秒和服务端要求的较长时间退避，受单次合成 105 秒总时限约束。转写不参与朗读限流。
- 本项目朗读限额为 100 次/日，按美国太平洋时间零点重置。Redis 按模型和当地日期累计发送尝试（含重试）。备课入队前检查余量，听力按 20 次估算，口语示范按 4 次估算，延期生成的听力和无需重做的部分不计入。余量不足时提示稍后再试。这是预检，无法预留 Google 额度或统计部署前、其他应用和独立 Redis 的用量。
- 上游自托管 workers 镜像没有健康检查。`apps/web/scripts/check-worker.cjs` 使用配置的 Redis 查询内容提取、音频生成和口语评分队列，三个队列都要有 worker。此检查反映队列注册状态，单实例部署还应实测作业执行。
- `.github/workflows/fork-arm64.yml` 仅在本 fork 的 main 上运行。两个原生 ARM64 作业执行镜像冒烟测试，再推送以完整提交 SHA 标记的 GHCR 镜像，并短期保存同一次构建的压缩包。上游生产部署、OSS 发布、桌面发布、下载检查和 TUI 发布已在 fork 的 Actions 设置中停用。新建 fork 时需要重新停用这些流程。

## 同步上游

1. 在干净的工作树执行 `git fetch upstream`、`git switch main`、`git pull --ff-only origin main`、`git merge upstream/main`，随后执行 `git submodule update --init --recursive`。
2. 解决冲突时检查 CLI 版本和 PDF 启动参数、语音注册表、凭据绑定、镜像运行依赖和新增工作流。先检查外部部署和发布权限。按上游说明评估数据库变更，发生冲突时运行相关测试后再完成合并。
3. 执行 `git push origin main`。确认同一 SHA 的 CI、适用检查和两个 Fork ARM64 作业成功。只使用对应 SHA 的镜像。
4. 部署前备份 Compose 文件、环境和 PostgreSQL。保留现有镜像和卷，检查磁盘余量。如果上游有迁移，单独复核迁移和恢复方案。
5. 在安装目录让 web、workers 指向 `ghcr.io/runzhouli/sotto-web` 和 `ghcr.io/runzhouli/sotto-workers`，以 `SOTTO_IMAGE_TAG` 指定完整 SHA。保留原有网络、资源限制和 credential-sync。执行 `docker compose config -q` 和 `docker compose pull web workers`。私有包需要只读包权限。没有包权限时从对应 Actions 运行下载两个镜像归档，分别执行 `sha256sum -c web.sha256`、`sha256sum -c workers.sha256` 和 `zstd -dc ROLE.tar.zst | docker load`，将 ROLE 换成 web 或 workers。核对镜像的架构和 revision 标签。
6. 执行 `docker compose up -d --no-deps --wait web workers`。检查五个服务健康、匿名请求受限、两端 CLI 版本、ApiUsageLog 中的模型、英德语音往返和独立测试环境的 PDF 建课。不要提交学习者的测级答案。
7. 如需回滚，恢复备份配置及此前的语音设置，按之前的服务清单重建 web、workers 和所需的语音服务。没有数据库变更时无需恢复数据库。需要恢复时先停止写入并将备份还原到独立库核验，防止覆盖后续学习记录。

## 可独立贡献给上游的部分

建议分开讨论 Codex PDF 兼容性及回归测试、Gemini 语音提供方和容器健康检查。个人模型默认值、镜像命名空间和部署安排留在 fork。
