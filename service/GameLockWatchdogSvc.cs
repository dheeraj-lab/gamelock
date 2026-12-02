using System;
using System.Diagnostics;
using System.ServiceProcess;
using System.Threading;

namespace IronGateLockWatchdog
{
    public class GameLockWatchdogService : ServiceBase
    {
        private Thread _watchThread;
        private volatile bool _running;

        public GameLockWatchdogService()
        {
            this.ServiceName = "GameLockWatchdogSvc";
            this.CanStop = true;
            this.CanPauseAndContinue = false;
        }

        protected override void OnStart(string[] args)
        {
            _running = true;
            _watchThread = new Thread(WatchLoop);
            _watchThread.IsBackground = true;
            _watchThread.Start();
        }

        protected override void OnStop()
        {
            _running = false;
        }

        private void WatchLoop()
        {
            while (_running)
            {
                try
                {
                    using (ServiceController sc = new ServiceController("GameLockCoreSvc"))
                    {
                        if (sc.Status == ServiceControllerStatus.Stopped || sc.Status == ServiceControllerStatus.StopPending)
                        {
                            try
                            {
                                sc.Start();
                            }
                            catch
                            {
                                ProcessStartInfo psi = new ProcessStartInfo("sc.exe", "start GameLockCoreSvc");
                                psi.CreateNoWindow = true;
                                psi.UseShellExecute = false;
                                using (Process p = Process.Start(psi))
                                {
                                    if (p != null) p.WaitForExit(3000);
                                }
                            }
                        }
                    }
                }
                catch { }
                Thread.Sleep(1500);
            }
        }
    }

    public static class Program
    {
        public static void Main(string[] args)
        {
            if (Environment.UserInteractive)
            {
                Console.WriteLine("GameLock Watchdog Service binary. Install via Install-GameLock.ps1.");
                return;
            }
            ServiceBase.Run(new GameLockWatchdogService());
        }
    }
}
