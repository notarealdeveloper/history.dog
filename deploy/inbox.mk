# Install a reviewed copy. The timer never executes a fresh Git checkout.
INBOX_HOME := $(HOME)/.local/share/history-dog-inbox
INBOX_UNITS := $(HOME)/.config/systemd/user

.PHONY: suggestions post-suggestions test-inbox install-inbox stop-inbox
suggestions:
	@python3 -I deploy/inbox.py review

post-suggestions:
	@python3 -I deploy/inbox.py post

test-inbox:
	python3 -B deploy/test_inbox.py

install-inbox:
	test -s "$(HOME)/.config/history.dog/inbox-key"
	test "$$(gh api --hostname github.com user --jq .login)" = notarealdeveloper
	install -d -m 700 "$(INBOX_HOME)"
	install -m 600 deploy/inbox.py "$(INBOX_HOME)/"
	mkdir -p "$(INBOX_UNITS)"
	install -m 644 deploy/history-dog-inbox.service deploy/history-dog-inbox.timer "$(INBOX_UNITS)/"
	systemctl --user daemon-reload
	systemctl --user enable --now history-dog-inbox.timer

stop-inbox:
	systemctl --user disable --now history-dog-inbox.timer
	systemctl --user stop history-dog-inbox.service
