pipeline {
    agent any

    options {
        ansiColor('xterm')
        timeout(time: 30, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '10'))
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

        stage('9. Post-build') {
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
        always {
            sh 'docker system prune -f --filter "until=24h" || true'
        }
    }
}
