#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::mem::size_of;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

    pub struct ChildProcessJob {
        handle: HANDLE,
    }

    unsafe impl Send for ChildProcessJob {}
    unsafe impl Sync for ChildProcessJob {}

    impl ChildProcessJob {
        pub fn new() -> Result<Self, String> {
            unsafe {
                let handle = CreateJobObjectW(None, None)
                    .map_err(|e| format!("CreateJobObjectW failed: {e}"))?;
                let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast::<c_void>(),
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                )
                .map_err(|e| {
                    let _ = CloseHandle(handle);
                    format!("SetInformationJobObject failed: {e}")
                })?;
                Ok(Self { handle })
            }
        }

        pub fn assign_pid(&self, pid: u32) -> Result<(), String> {
            unsafe {
                let proc = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid)
                    .map_err(|e| format!("OpenProcess({pid}) failed: {e}"))?;
                let res = AssignProcessToJobObject(self.handle, proc);
                let _ = CloseHandle(proc);
                res.map_err(|e| format!("AssignProcessToJobObject({pid}) failed: {e}"))
            }
        }
    }

    impl Drop for ChildProcessJob {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseHandle(self.handle);
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub struct ChildProcessJob;

    impl ChildProcessJob {
        pub fn new() -> Result<Self, String> {
            Ok(Self)
        }

        pub fn assign_pid(&self, _pid: u32) -> Result<(), String> {
            Ok(())
        }
    }
}

pub use imp::ChildProcessJob;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_and_drops_job_object_cleanly() {
        let job = ChildProcessJob::new().expect("job creation should succeed");
        drop(job);
    }
}
