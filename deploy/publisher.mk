# GitHub bundles the Worker, compiles the book and tests the renderer.
# The installed publisher never runs build scripts from a release.
.PHONY: publisher-bundle cloud-publisher-bundle install-publisher install-cloud-publisher stop-publisher test-publisher
publisher-bundle: archive web-book
	$(WRANGLER) deploy --dry-run --outdir build/bundle
	rm -rf build/publish
	mkdir build/publish
	cp build/bundle/worker.js wrangler.jsonc build/publish/
	cp -R site build/publish/

# Keep compatibility with the installed, offline-capable publisher. CI restores
# just the tested press on an exact hit, never a previous website or Worker.
cloud-publisher-bundle: cloud-config
	$(MAKE) prepare-press bundle-worker package-site

.PHONY: prepare-press bundle-worker package-site
prepare-press:
	docker build -t history-dog:check .
	@revision=$$(python3 -c 'import json; print(json.load(open("build/approved.json"))["revision"])'); \
	docker run --rm -i --network none history-dog:check python3 -B - "$$revision" < tests/press.py
	rm -rf build/publish/press
	mkdir -p build/publish/press
	@set -eu; image=$$(docker create history-dog:check); \
	trap 'docker rm "$$image" >/dev/null' EXIT; \
	docker cp "$$image:/archive/." build/publish/press/
	cmp build/approved.json build/publish/press/build/approved.json

bundle-worker:
	$(WRANGLER) deploy --dry-run --containers-rollout none --config wrangler.cloud.jsonc --outdir build/cloud-bundle

package-site:
	cmp build/approved.json build/publish/press/build/approved.json
	test -s build/publish/press/build/history-dog.pdf
	rm -rf build/publish/site
	cp build/cloud-bundle/cloud-entry.js build/publish/worker.js
	cp wrangler.cloud.jsonc build/publish/wrangler.jsonc
	cp -R site build/publish/

PUBLISHER_HOME := $(HOME)/.local/share/history-dog-publish
PUBLISHER_UNITS := $(HOME)/.config/systemd/user

# Restage the runtime locally only when installing reviewed source.
install-cloud-publisher: cloud-config
	docker build --target base -t history-dog-press-base:installed .
	install -d -m 700 "$(PUBLISHER_HOME)"
	install -m 600 deploy/press.Dockerfile "$(PUBLISHER_HOME)/Dockerfile"
	$(MAKE) install-publisher PRESS=cloud

install-publisher:
	gh auth status --hostname github.com >/dev/null 2>&1
	$(WRANGLER) --version
	install -d -m 700 "$(PUBLISHER_HOME)"
	install -m 600 deploy/publish.py "$(PUBLISHER_HOME)/"
	@if [ "$(PRESS)" = cloud ]; then \
		test -s "$(PUBLISHER_HOME)/Dockerfile"; \
		install -m 600 wrangler.cloud.jsonc "$(PUBLISHER_HOME)/wrangler.jsonc"; \
		printf 'CLOUDFLARE_AUTH_PROFILE=%s\n' '$(or $(CLOUDFLARE_AUTH_PROFILE),default)' > "$(PUBLISHER_HOME)/profile"; \
	else \
		install -m 600 wrangler.jsonc "$(PUBLISHER_HOME)/"; \
		printf 'CLOUDFLARE_AUTH_PROFILE=%s\n' '$(or $(CLOUDFLARE_AUTH_PROFILE),history-dog)' > "$(PUBLISHER_HOME)/profile"; \
	fi
	printf '%s\n' '$(WRANGLER)' > "$(PUBLISHER_HOME)/wrangler-command"
	mkdir -p "$(PUBLISHER_UNITS)"
	install -m 644 deploy/history-dog-publish.service deploy/history-dog-publish.timer "$(PUBLISHER_UNITS)/"
	systemctl --user daemon-reload
	systemctl --user enable --now history-dog-publish.timer

stop-publisher:
	systemctl --user disable --now history-dog-publish.timer
	systemctl --user stop history-dog-publish.service

test-publisher:
	python3 -B deploy/test_publish.py
