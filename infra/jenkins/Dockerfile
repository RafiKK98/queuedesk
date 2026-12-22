# syntax=docker/dockerfile:1

# Pinned official Bun image supplies a glibc Bun binary matching packageManager.
FROM oven/bun:1.4.5 AS bun-runtime

# Official Jenkins LTS image with Java 21; pinned to a concrete LTS release.
FROM jenkins/jenkins:2.580.3-jdk21

USER root

COPY --from=bun-runtime /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx

# Install the Docker CLI, Buildx, and Compose plugins only; no Docker daemon
# runs here. The Jenkins container talks to the host daemon through the mounted
# socket.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl; \
    install -m 0755 -d /etc/apt/keyrings; \
    curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc; \
    chmod a+r /etc/apt/keyrings/docker.asc; \
    . /etc/os-release; \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends docker-ce-cli docker-buildx-plugin docker-compose-plugin; \
    rm -rf /var/lib/apt/lists/*

# Install only the direct plugins required for this Pipeline; the plugin
# manager resolves compatible transitive plugin dependencies.
COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt

# Mark bind-mounted repository safe for non-root jenkins user
RUN git config --global --add safe.directory /workspace/queuedesk

USER jenkins
