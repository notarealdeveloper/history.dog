WRANGLER ?= npx --yes wrangler@4.176.0
PORT ?= 8080
OPEN ?= $(if $(filter Darwin,$(shell uname -s)),open,xdg-open)

.PHONY: preview deploy check
preview:
	python3 -m http.server $(PORT) --bind 127.0.0.1 --directory site

deploy:
	$(WRANGLER) deploy

check:
	@set -e; cd site; for file in index.html archive.* *.svg plates/*.webp fonts/*; do \
		path=$$file; if [ "$$file" = index.html ]; then path=; fi; \
		curl --fail --silent --show-error --retry 2 "https://history.dog/$$path" | cmp - "$$file"; \
		echo "Verified $$file"; \
	done

.PHONY: db
db:
	@printf '%s\n' '{"version":1,"kind":"website","title":"The Hancock Mahan Clegg Myles Wilkes Tillotson Family Archive","path":"site/index.html","url":"https://history.dog/"}'

.PHONY: book book-pdf
book: book-pdf
	@$(OPEN) build/history-dog.pdf >/dev/null &

book-pdf:
	latexmk -lualatex -interaction=nonstopmode -halt-on-error -file-line-error \
		-outdir=build -jobname=history-dog master.tex
	@echo "Book: build/history-dog.pdf"
