pipeline {
    agent any

    stages {

        stage('Test Jenkins') {
            steps {
                echo '========================================'
                echo 'Jenkins is working'
                echo '========================================'
            }
        }

        stage('Checkout GitHub') {
            steps {
                git branch: 'main',
                    url: 'https://github.com/Gajarla/recruitment-ai.git'
            }
        }

        stage('Check Node.js') {
            steps {
                bat 'node -v'
                bat 'npm -v'
            }
        }

        stage('Install Dependencies') {
            steps {
                bat 'npm ci'
            }
        }

        stage('Build Application') {
            steps {
                bat 'npm run build'
            }
        }

        stage('SonarQube Analysis') {
            steps {
                script {
                    def scannerHome = tool 'SonarScanner'

                    withSonarQubeEnv(
                        installationName: 'SonarQube',
                        credentialsId: 'sonarqube-token'
                    ) {
                        bat "\"${scannerHome}\\bin\\sonar-scanner.bat\" -Dsonar.token=%SONAR_AUTH_TOKEN%"
                    }
                }
            }
        }

        stage('Quality Gate') {
            steps {
                timeout(time: 10, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }

        stage('Test Production Access') {
            steps {
                bat '''
                    echo ========================================
                    echo Testing Production Access
                    echo ========================================

                    echo.
                    echo [1] Checking production folder...
                    if not exist "E:\\Apps\\recruitment-ai" (
                        echo ERROR: Production folder not found!
                        exit /b 1
                    )

                    dir E:\\Apps\\recruitment-ai

                    echo.
                    echo [2] Checking NSSM...
                    "E:\\nssm-2.24\\nssm-2.24\\win64\\nssm.exe" status RecruitmentAI

                    if errorlevel 1 (
                        echo ERROR: RecruitmentAI service check failed!
                        exit /b 1
                    )

                    echo.
                    echo [3] Checking port 4010...
                    powershell -NoProfile -Command "$r = Test-NetConnection 127.0.0.1 -Port 4010 -WarningAction SilentlyContinue; if (-not $r.TcpTestSucceeded) { exit 1 }"

                    if errorlevel 1 (
                        echo ERROR: Port 4010 is not reachable!
                        exit /b 1
                    )

                    echo.
                    echo ========================================
                    echo Production Access Test PASSED
                    echo ========================================
                '''
            }
        }

        stage('Check Build Output') {
            steps {
                bat 'dir dist'
            }
        }
    }
}
