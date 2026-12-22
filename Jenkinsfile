pipeline {
    agent any

    options {
        timeout(time: 30, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '10'))
        disableConcurrentBuilds()
    }

    stages {
        stage('1. Checkout') {
            steps {
                checkout scm
                script {
                    env.GIT_COMMIT_SHA = sh(returnStdout: true, script: 'git rev-parse HEAD').trim()
                    env.GIT_COMMIT_SHORT = sh(returnStdout: true, script: 'git rev-parse --short HEAD').trim()
                    def branchName = env.BRANCH_NAME ?: 'main'
                    echo "Checking out branch ${branchName} at commit ${env.GIT_COMMIT_SHA}"
                }
            }
        }

        stage('2. Environment') {
            steps {
                sh '''
                    echo "=== SYSTEM & RUNTIME INFO ==="
                    bun --version
                    docker --version
                    docker buildx version
                    docker compose version
                    git status -s
                '''
            }
        }

        stage('3. Install dependencies') {
            steps {
                sh 'bun install --frozen-lockfile'
            }
        }

        stage('4. Lint') {
            steps {
                sh 'bun run lint'
            }
        }

        stage('5. Type checking') {
            steps {
                sh 'bun run typecheck'
            }
        }

        stage('6. Tests') {
            steps {
                withCredentials([string(credentialsId: 'queuedesk-database-url', variable: 'DATABASE_URL')]) {
                    sh 'bun run test'
                }
            }
        }

        stage('7. Application build') {
            steps {
                sh 'bun run build'
            }
        }

        stage('8. Docker image builds') {
            steps {
                script {
                    def shortSha = env.GIT_COMMIT_SHORT ?: 'latest'
                    echo "Building Docker images for tag: ${shortSha}"
                    sh "docker build -f apps/web/Dockerfile -t queuedesk-web:${shortSha} -t queuedesk-web:latest ."
                    sh "docker build -f services/worker/Dockerfile -t queuedesk-worker:${shortSha} -t queuedesk-worker:latest ."
                }
            }
        }

        stage('9. End-to-end smoke test') {
            steps {
                sh '''
                    set -eu

                    export COMPOSE_PROJECT_NAME=queuedesk-ci-smoke
                    export WEB_PORT=3100
                    export POSTGRES_PORT=5434
                    export RABBITMQ_PORT=5673
                    export RABBITMQ_MANAGEMENT_PORT=15673
                    export SMOKE_BASE_URL=http://host.docker.internal:3100
                    export SMOKE_TIMEOUT_MS=90000

                    compose() {
                        docker compose -p "$COMPOSE_PROJECT_NAME" "$@"
                    }

                    cleanup() {
                        compose down -v --remove-orphans >/dev/null 2>&1 || true
                        docker image rm -f queuedesk-ci-smoke-web queuedesk-ci-smoke-worker queuedesk-ci-smoke-migrate >/dev/null 2>&1 || true
                    }

                    trap cleanup EXIT
                    compose down -v --remove-orphans >/dev/null 2>&1 || true
                    compose up --build -d

                    ready=0
                    for attempt in $(seq 1 60); do
                        web_status=$(docker inspect --format '{{.State.Health.Status}}' "${COMPOSE_PROJECT_NAME}-web-1" 2>/dev/null || true)
                        worker_status=$(docker inspect --format '{{.State.Health.Status}}' "${COMPOSE_PROJECT_NAME}-worker-1" 2>/dev/null || true)
                        if [ "$web_status" = "healthy" ] && [ "$worker_status" = "healthy" ]; then
                            ready=1
                            break
                        fi
                        if [ "$web_status" = "unhealthy" ] || [ "$worker_status" = "unhealthy" ]; then
                            break
                        fi
                        sleep 3
                    done

                    if [ "$ready" != "1" ]; then
                        echo "Smoke stack did not become healthy (web=${web_status:-missing}, worker=${worker_status:-missing})."
                        compose ps
                        compose logs --no-color --tail=200
                        exit 1
                    fi

                    bun run smoke
                '''
            }
        }

        stage('10. Post-build') {
            steps {
                echo "Pipeline completed successfully for commit ${env.GIT_COMMIT_SHA}"
            }
        }
    }

    post {
        success {
            echo 'Pipeline status: SUCCESS'
        }
        failure {
            echo 'Pipeline status: FAILURE. Inspect diagnostics above.'
        }
    }
}
