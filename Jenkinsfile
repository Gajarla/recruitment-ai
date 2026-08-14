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
                bat '''
                    echo ================================
                    echo Checking Node.js
                    echo ================================
                    node -v

                    echo ================================
                    echo Checking npm
                    echo ================================
                    npm -v
                '''
            }
        }

        stage('Install Dependencies') {
            steps {
                bat '''
                    echo ================================
                    echo Installing dependencies
                    echo ================================
                    npm ci
                '''
            }
        }

        stage('Build Application') {
            steps {
                bat '''
                    echo ================================
                    echo Building Application
                    echo ================================
                    npm run build
                '''
            }
        }

        stage('SonarQube Analysis') {
            steps {
                script {
                    def scannerHome = tool 'SonarScanner'

                    withSonarQubeEnv('SonarQube') {
                        bat "\"${scannerHome}\\bin\\sonar-scanner.bat\""
                    }
                }
            }
        }

        stage('Check Build Output') {
            steps {
                bat '''
                    echo ================================
                    echo Checking dist folder
                    echo ================================

                    if not exist dist (
                        echo ERROR: dist folder was not created
                        exit /b 1
                    )

                    dir dist
                '''
            }
        }
    }
}
