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
            echo Checking production folder...
            dir E:\\Apps\\recruitment-ai

            echo.
            echo Checking NSSM...
            "E:\\nssm-2.24\\nssm-2.24\\win64\\nssm.exe" status RecruitmentAI

            echo.
            echo Checking port 4010...
            powershell -Command "Test-NetConnection 127.0.0.1 -Port 4010"

            echo.
            echo ========================================
            echo Production Access Test Completed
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
