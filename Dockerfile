# Build trusted manuscript pages once. The runtime never runs TeX or a browser on customer text.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0 AS base
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates curl unzip texlive-base tex-gyre fonts-texgyre poppler-utils && rm -rf /var/lib/apt/lists/*
RUN curl --retry 3 -fsSL https://mirrors.ctan.org/fonts/ebgaramond.zip -o /tmp/eb.zip && \
    echo '853cbacfe4355e851f520946417c91532d756dcaec756002e75648a13c18f769  /tmp/eb.zip' | sha256sum -c - && \
    mkdir -p /usr/local/share/texmf/fonts/opentype/ebgaramond && unzip -jo /tmp/eb.zip '*/opentype/*.otf' '*/doc/OFL.txt' -d /usr/local/share/texmf/fonts/opentype/ebgaramond && \
    mktexlsr && rm /tmp/eb.zip
RUN python3 -m venv /opt/pdf && /opt/pdf/bin/pip install --no-cache-dir PyMuPDF==1.26.7
ENV PATH=/opt/pdf/bin:$PATH
WORKDIR /archive
FROM base AS press
RUN apt-get update && apt-get install -y --no-install-recommends make nodejs chromium latexmk texlive-luatex texlive-latex-extra fonts-liberation fonts-urw-base35 && rm -rf /var/lib/apt/lists/*
# Headless Chrome runs only during this isolated image build on reviewed local files.
RUN printf '%s\n' '#!/bin/sh' 'exec /usr/bin/chromium --no-sandbox --disable-dev-shm-usage "$@"' > /usr/local/bin/chrome-press && chmod +x /usr/local/bin/chrome-press
ENV CHROME=/usr/local/bin/chrome-press
COPY . .
RUN --network=none ARCHIVE_COMMITTED_COMICS=1 make book-pdf && kpsewhich EBGaramond-Regular.otf

# A restrictive umask on a publisher must not lock the unprivileged
# renderer out of the reviewed manuscript. Only build inputs are copied.
RUN chmod -R u=rwX,go=rX /archive

FROM base AS renderer
COPY --from=press /archive /archive
RUN kpsewhich EBGaramond-Regular.otf && kpsewhich texgyreheros-bold.otf
USER 65534:65534
RUN --network=none python3 -B -c 'import runpy; runpy.run_path("orders/renderer.py")' && test -r build/history-dog.pdf
EXPOSE 8080
CMD ["python3", "-B", "orders/renderer.py", "serve"]
