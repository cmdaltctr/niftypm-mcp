# [3.0.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v2.1.1...v3.0.0) (2026-12-03)


* Merge pull request [#5](https://github.com/cmdaltctr/niftypm-mcp/issues/5) from cmdaltctr/feat/v3-migration-plan ([a7dbd25](https://github.com/cmdaltctr/niftypm-mcp/commit/a7dbd25278ecac9e88424c70624f20bc7484c155))


### Bug Fixes

* **deps:** bump cross-spawn to 7.1.2 to clear critical audit finding ([4ec8367](https://github.com/cmdaltctr/niftypm-mcp/commit/4ec83670e87ec77506bae8811f66df8fcfe29716))
* **local-sync:** map v3 task identifier and expand labels/assignees ([4896314](https://github.com/cmdaltctr/niftypm-mcp/commit/4896314bf155b510234c65013cbb7f4eade44aaa))
* **tasks:** pass or resolve projectId on v3 task creation ([0183a58](https://github.com/cmdaltctr/niftypm-mcp/commit/0183a58b26cb7c920e9ed5ff601c7bcd3a2741d7))
* **test:** read v3 document content schema from tracked fixture ([5a3ab99](https://github.com/cmdaltctr/niftypm-mcp/commit/5a3ab994e7bf644182e5096969b3533ebc59f705))
* **v3:** address PR [#5](https://github.com/cmdaltctr/niftypm-mcp/issues/5) CodeRabbit and diff-review findings ([c3f0140](https://github.com/cmdaltctr/niftypm-mcp/commit/c3f014039bcfa61a635733a386f98075945c5ca3))


### Features

* **checklists:** migrate checklist tools to NiftyPM API v3 ([7e7fe43](https://github.com/cmdaltctr/niftypm-mcp/commit/7e7fe438a944f1302eb0ce5bd748fc3234dd34ad))
* **client:** add NiftyPM API v3 request layer ([3d4cb98](https://github.com/cmdaltctr/niftypm-mcp/commit/3d4cb98a0d9e5d77d4ce4ba49ee96b610cecd0e2))
* **core-tools:** migrate labels, members, chats, and custom fields to API v3 ([b79d89e](https://github.com/cmdaltctr/niftypm-mcp/commit/b79d89e531eb68834d64559b742540e66be7dd73))
* **documents,files:** migrate documents and files tools to API v3 ([987142a](https://github.com/cmdaltctr/niftypm-mcp/commit/987142a672f867ab37c66e8e08944583f17a343a))
* **local-sync:** migrate mirror fetches and mutation interception to API v3 ([7ce9980](https://github.com/cmdaltctr/niftypm-mcp/commit/7ce998064e43c59a02b3bfab99385ff7108c5625))
* **messages,webhooks,time,users:** migrate remaining domain tools to API v3 ([0ffd689](https://github.com/cmdaltctr/niftypm-mcp/commit/0ffd6895eecf2144600e955b29a61d17e584cd6c))
* **projects,subteams:** migrate projects and portfolios tools to API v3 ([32a3bce](https://github.com/cmdaltctr/niftypm-mcp/commit/32a3bce7e05aba18b9b59f4f4fc7bdd7919e5dac))
* **taskgroups,milestones:** migrate statuses and lists tools to API v3 ([4096687](https://github.com/cmdaltctr/niftypm-mcp/commit/40966875253b5da0359d53415aa9bc3454bbfb1b))
* **tasks:** migrate 22 task tools to NiftyPM API v3 ([a524115](https://github.com/cmdaltctr/niftypm-mcp/commit/a5241151ee9c549e7771672f5b5a3185bf62f62a))
* **tools:** add legacy v1.0 sunset notices and v3 migration contract tests ([c959130](https://github.com/cmdaltctr/niftypm-mcp/commit/c959130abee4b4b68b87a454c52dcfbbdb830ba5))


### BREAKING CHANGES

* 99 migrated MCP tools now return NiftyPM API v3 camelCase response shapes, use cursor-based pagination instead of offset, and drop NIFTYPM_TEAM_TOKEN and private api.niftypm.com routes in favour of public /api/v3 endpoints.

## [2.1.1](https://github.com/cmdaltctr/niftypm-mcp/compare/v2.1.0...v2.1.1) (2026-11-23)


### Bug Fixes

* **milestones:** send start and end dates so milestones show on the roadmap ([3da7c5d](https://github.com/cmdaltctr/niftypm-mcp/commit/3da7c5da8ebf7aecb9ffa683fdd5aab2481e434e))

# [2.1.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v2.0.2...v2.1.0) (2026-11-23)


### Bug Fixes

* **local-sync:** keep a project disabled by a rescan from regaining ownership ([fd116e8](https://github.com/cmdaltctr/niftypm-mcp/commit/fd116e828c20fa073ad457bc51a5ffdf5a5dd7d0))


### Features

* **ui:** add API token, team token and checklists toggle to the configurator ([8f223ee](https://github.com/cmdaltctr/niftypm-mcp/commit/8f223ee763d7c2255bf1bdc3e74521f1e1dc3cd5))

## [2.0.2](https://github.com/cmdaltctr/niftypm-mcp/compare/v2.0.1...v2.0.2) (2026-11-23)


### Bug Fixes

* **local-sync:** rescan mirrors when a mutation targets an unknown entity id ([25b2618](https://github.com/cmdaltctr/niftypm-mcp/commit/25b2618fc167d2a2469880ffa9b1d03be9b6dfa0))

## [2.0.1](https://github.com/cmdaltctr/niftypm-mcp/compare/v2.0.0...v2.0.1) (2026-11-23)


### Bug Fixes

* **client:** show date-valued Retry-After correctly; clarify api-auth spec and rollback ([4b6d685](https://github.com/cmdaltctr/niftypm-mcp/commit/4b6d685e37e96a54eaf9dca509831ee092bcda3a))
* **client:** show Retry-After wait time on 429 rate-limit errors ([7fe1082](https://github.com/cmdaltctr/niftypm-mcp/commit/7fe108232951e195b7b7eba48cdfcf4606728935))
* **deps:** bump handlebars to 4.7.10 to clear critical audit findings ([dd07e80](https://github.com/cmdaltctr/niftypm-mcp/commit/dd07e80242b398448fdb57185b552b835d2034d3))

# [2.0.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.6.0...v2.0.0) (2026-10-08)


* fix(documents)!: use v3 for native document reads ([118f192](https://github.com/cmdaltctr/niftypm-mcp/commit/118f19282dcf44d777f576ec5325e5dc7ad29bbe))
* fix(sync)!: require opt-in and protect local mirrors ([829a0dd](https://github.com/cmdaltctr/niftypm-mcp/commit/829a0dd289e99490c692d71b2d72d1c9aa3359d3))


### Bug Fixes

* **deps:** update proxy-addr and npm bundled tar for known CVEs ([be61bd1](https://github.com/cmdaltctr/niftypm-mcp/commit/be61bd1dbaf8732f42f0319f0d3a9dd4e1ebbb7b))
* **sync:** report skipped unsupported mutations safely ([bc52cd8](https://github.com/cmdaltctr/niftypm-mcp/commit/bc52cd8b3edb96fab3e18330297aebe3a5dca81f))


### BREAKING CHANGES

* automatic local mirror sync is disabled unless NIFTYPM_AUTO_SYNC=true. Manual empty overwrites require --allow-empty.
* document metadata reads return v3 camelCase fields. Use niftypm_get_document_content for the Markdown body.

# [1.6.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.5.0...v1.6.0) (2026-10-07)


### Bug Fixes

* **documents:** match content inputs to the NiftyPM API schema ([2aa6eb8](https://github.com/cmdaltctr/niftypm-mcp/commit/2aa6eb886da250eccc5951340484fe9cc4a90961))


### Features

* **auth:** add API token as primary credential, OAuth as fallback ([12af394](https://github.com/cmdaltctr/niftypm-mcp/commit/12af3944b1fdf33f91cd59be455451c24cf5355f))

# [1.5.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.4.0...v1.5.0) (2026-07-01)


### Features

* **cli:** add CLI subcommands, local auto-sync, and reverse-sync engine ([4626d24](https://github.com/cmdaltctr/niftypm-mcp/commit/4626d2404dde36e4c66c7f0ea1f257bfb9f353d1))

# [1.4.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.3.0...v1.4.0) (2026-06-23)


### Features

* **skills:** add reverse-sync script and workflow to s-niftypm bundle ([fa89f64](https://github.com/cmdaltctr/niftypm-mcp/commit/fa89f6452b6b71da035e9afceab693fddbc1c941))

# [1.3.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.2.3...v1.3.0) (2026-06-22)


### Features

* **skills:** bundle s-niftypm AI agent skill ([85ea30e](https://github.com/cmdaltctr/niftypm-mcp/commit/85ea30e31fa26bb499956e1e4127a0c11d0c7fc8))
* **tools:** add checklist tools, expand list_tasks params, fix API drift ([45b032a](https://github.com/cmdaltctr/niftypm-mcp/commit/45b032a393648206c9fbfbe9963fa6618a173353))

## [1.2.3](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.2.2...v1.2.3) (2026-06-10)


### Bug Fixes

* **mcp-niftypm:** align tool implementations with API spec ([5331112](https://github.com/cmdaltctr/niftypm-mcp/commit/533111241289e7d8954f45cace105a73d964029d))
* **milestones:** make project_id required and add is_list query param ([bbceed3](https://github.com/cmdaltctr/niftypm-mcp/commit/bbceed3a3c3810d555a6e4e3f39d0a70ca97655a))

## [1.2.2](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.2.1...v1.2.2) (2026-06-09)


### Bug Fixes

* **tools:** expose dependency and roadmap fields on update_task ([8155d18](https://github.com/cmdaltctr/niftypm-mcp/commit/8155d183d5e1b6ee5ecddcf213e4377f0a713ffb))

## [1.2.1](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.2.0...v1.2.1) (2026-06-09)


### Bug Fixes

* **tools:** align tool schemas with NiftyPM API contracts ([e274204](https://github.com/cmdaltctr/niftypm-mcp/commit/e274204d8496aecc6088beea386e1336c15f4abf))

# [1.2.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.1.0...v1.2.0) (2026-06-09)


### Features

* **config:** auto-load .env file from project root ([c8f8005](https://github.com/cmdaltctr/niftypm-mcp/commit/c8f8005fd351e871a8542874046bf1cdd24923c1))
* **tools:** support disabling individual tools via DISABLED_TOOLS env var ([e004732](https://github.com/cmdaltctr/niftypm-mcp/commit/e004732b521834a795a15a704aec88e985b3b432))

# [1.1.0](https://github.com/cmdaltctr/niftypm-mcp/compare/v1.0.0...v1.1.0) (2026-06-09)


### Bug Fixes

* **test:** add missing enabledTools keys to mock configs ([66ddfc9](https://github.com/cmdaltctr/niftypm-mcp/commit/66ddfc9d4d4ddc52a345ae66c8824f06e3614195))


### Features

* **tools:** add file upload and 11 new API tools ([a0f0d40](https://github.com/cmdaltctr/niftypm-mcp/commit/a0f0d400246002bda2bdb71e318466e6916921be))
* **ui:** add NiftyPM configurator HTML page ([a414111](https://github.com/cmdaltctr/niftypm-mcp/commit/a414111a7d08b084392af5cf06b3bd8e51e19832))

# 1.0.0 (2026-06-08)


### Features

* systematically initialise NiftyPM MCP server ([22904fe](https://github.com/cmdaltctr/niftypm-mcp/commit/22904fe6a8418a4582842f8906711dc8fa6e4599))
