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

        /*
         * ================================================
         * NEW CD STAGE
         * Existing stages above are NOT changed.
         * ================================================
         */

        stage('Deploy to Production') {
            steps {
                bat '''
                    echo ========================================
                    echo STARTING PRODUCTION DEPLOYMENT
                    echo ========================================

                    echo.
                    echo [1] Checking Jenkins build output...

                    if not exist "%WORKSPACE%\\dist" (
                        echo ERROR: Jenkins dist folder not found!
                        exit /b 1
                    )

                    dir "%WORKSPACE%\\dist"

                    echo.
                    echo [2] Checking production folder...

                    if not exist "E:\\Apps\\recruitment-ai" (
                        echo ERROR: Production folder not found!
                        exit /b 1
                    )

                    echo.
                    echo [3] Creating backup folder...

                    if not exist "E:\\Apps\\recruitment-ai\\backups" (
                        mkdir "E:\\Apps\\recruitment-ai\\backups"
                    )

                    echo.
                    echo [4] Creating timestamp...

                    for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "STAMP=%%i"

                    echo Backup timestamp: %STAMP%

                    echo.
                    echo [5] Backing up current production dist...

                    if exist "E:\\Apps\\recruitment-ai\\dist" (

                        mkdir "E:\\Apps\\recruitment-ai\\backups\\dist_%STAMP%"

                        robocopy "E:\\Apps\\recruitment-ai\\dist" "E:\\Apps\\recruitment-ai\\backups\\dist_%STAMP%" /E /R:2 /W:2

                        if errorlevel 8 (
                            echo ERROR: Production dist backup failed!
                            exit /b 1
                        )

                        echo Production dist backup completed.

                    ) else (

                        echo WARNING: Existing production dist not found.
                        echo Continuing with deployment.

                    )

                    echo.
                    echo [6] Stopping RecruitmentAI service...

                    "E:\\nssm-2.24\\nssm-2.24\\win64\\nssm.exe" stop RecruitmentAI

                    timeout /t 5 /nobreak >nul

                    echo.
                    echo [7] Checking RecruitmentAI service status...

                    "E:\\nssm-2.24\\nssm-2.24\\win64\\nssm.exe" status RecruitmentAI

                    echo.
                    echo [8] Removing old production dist...

                    if exist "E:\\Apps\\recruitment-ai\\dist" (
                        rmdir /S /Q "E:\\Apps\\recruitment-ai\\dist"
                    )

                    echo.
                    echo [9] Copying new build to production...

                    robocopy "%WORKSPACE%\\dist" "E:\\Apps\\recruitment-ai\\dist" /E /R:2 /W:2

                    if errorlevel 8 (
                        echo.
                        echo ========================================
                        echo ERROR: NEW BUILD COPY FAILED
                        echo ========================================

                        echo.
                        echo Attempting rollback...

                        if exist "E:\\Apps\\recruitment-ai\\dist" (
                            rmdir /S /Q "E:\\Apps\\recruitment-ai\\dist"
                        )

                        if exist "E:\\Apps\\recruitment-ai\\backups\\dist_%STAMP%" (
                            robocopy "E:\\Apps\\recruitment-ai\\backups\\dist_%STAMP%" "E:\\Apps\\recruitment-ai\\dist" /E /R:2 /W:2
                        )

                        echo.
                        echo Starting RecruitmentAI service...

                        "E:\\nssm-2.24\\nssm-2.24\\win64\\nssm.exe" start RecruitmentAI

                        timeout /t 10 /nobreak >nul

                        echo.
                        echo Rollback completed.
                        exit /b 1
                    )

                    echo.
                    echo New build copied successfully.

                    echo.
                    echo [10] Starting RecruitmentAI service...

                    "E:\\nssm-2.24\\nssm-2.24\\win64\\nssm.exe" start RecruitmentAI

                    timeout /t 10 /nobreak >nul

                    echo.
                    echo [11] Checking RecruitmentAI service...

                    "E:\\nssm-2.24\\nssm-2.24\\win64\\nssm.exe" status RecruitmentAI

                    if errorlevel 1 (
                        echo.
                        echo ERROR: RecruitmentAI service failed to start!
                        exit /b 1
                    )

                    echo.
                    echo [12] Checking port 4010...

                    powershell -NoProfile -Command "$r = Test-NetConnection 127.0.0.1 -Port 4010 -WarningAction SilentlyContinue; if (-not $r.TcpTestSucceeded) { exit 1 }"

                    if errorlevel 1 (
                        echo.
                        echo ========================================
                        echo ERROR: PORT 4010 IS NOT REACHABLE
                        echo ========================================
                        exit /b 1
                    )

                    echo.
                    echo [13] Checking deployed dist...

                    if not exist "E:\\Apps\\recruitment-ai\\dist\\index.js" (
                        echo ERROR: Production index.js not found!
                        exit /b 1
                    )

                    dir "E:\\Apps\\recruitment-ai\\dist"

                    echo.
                    echo ========================================
                    echo PRODUCTION DEPLOYMENT SUCCESSFUL
                    echo ========================================

                    echo.
                    echo Application:
                    echo E:\\Apps\\recruitment-ai

                    echo.
                    echo Service:
                    echo RecruitmentAI

                    echo.
                    echo Port:
                    echo 4010

                    echo.
                    echo Backup:
                    echo E:\\Apps\\recruitment-ai\\backups\\dist_%STAMP%

                    echo.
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
