# Only the GitHub runner builds from the checkout. The local timer accepts
# the public files and one already bundled Worker.
.PHONY: publisher-bundle install-publisher stop-publisher test-publisher
publisher-bundle: archive web-book
	$(WRANGLER) deploy --dry-run --outdir build/bundle
	rm -rf build/publish
	mkdir build/publish
	cp build/bundle/worker.js wrangler.jsonc build/publish/
	cp -R site build/publish/

PUBLISHER_HOME := $(HOME)/.local/share/history-dog-publish
PUBLISHER_UNITS := $(HOME)/.config/systemd/user

install-publisher:
	gh auth status --hostname github.com >/dev/null 2>&1
	$(WRANGLER) --version
	install -d -m 700 "$(PUBLISHER_HOME)"
	install -m 600 deploy/publish.py wrangler.jsonc "$(PUBLISHER_HOME)/"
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
