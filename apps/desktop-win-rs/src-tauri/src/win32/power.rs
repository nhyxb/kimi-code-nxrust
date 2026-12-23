use serde::{Deserialize, Serialize};
use std::sync::Mutex;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SleepPreventionMode {
    #[default]
    AllowSleep,
    PreventAppSuspension,
    PreventDisplaySleep,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreventSleepState {
    pub system: SleepPreventionMode,
    pub lid: bool,
    pub lid_supported: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lid_needs_repair: Option<bool>,
}

impl Default for PreventSleepState {
    fn default() -> Self {
        Self {
            system: SleepPreventionMode::AllowSleep,
            lid: false,
            lid_supported: false,
            lid_needs_repair: None,
        }
    }
}

pub struct PowerController {
    state: Mutex<PreventSleepState>,
}

impl Default for PowerController {
    fn default() -> Self {
        Self::new()
    }
}

impl PowerController {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(PreventSleepState::default()),
        }
    }

    pub fn current_state(&self) -> PreventSleepState {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn is_preventing_system_sleep(&self) -> bool {
        self.current_state().system != SleepPreventionMode::AllowSleep
    }

    pub fn set_system_mode(&self, mode: SleepPreventionMode) -> PreventSleepState {
        apply_execution_state(mode);
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard.system = mode;
        guard.clone()
    }

    pub fn set_lid_prevention(&self, _enabled: bool) -> PreventSleepState {
        self.current_state()
    }
}

#[cfg(windows)]
fn apply_execution_state(mode: SleepPreventionMode) {
    use windows::Win32::System::Power::{
        SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
    };
    let flags = match mode {
        SleepPreventionMode::AllowSleep => ES_CONTINUOUS,
        SleepPreventionMode::PreventAppSuspension => ES_CONTINUOUS | ES_SYSTEM_REQUIRED,
        SleepPreventionMode::PreventDisplaySleep => {
            ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
        }
    };
    unsafe {
        let _ = SetThreadExecutionState(flags);
    }
}

#[cfg(not(windows))]
fn apply_execution_state(_mode: SleepPreventionMode) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transitions_sleep_prevention_states() {
        let ctrl = PowerController::new();
        assert!(!ctrl.is_preventing_system_sleep());
        let s1 = ctrl.set_system_mode(SleepPreventionMode::PreventDisplaySleep);
        assert_eq!(s1.system, SleepPreventionMode::PreventDisplaySleep);
        assert!(ctrl.is_preventing_system_sleep());
        let s2 = ctrl.set_system_mode(SleepPreventionMode::AllowSleep);
        assert_eq!(s2.system, SleepPreventionMode::AllowSleep);
        assert!(!ctrl.is_preventing_system_sleep());
    }
}
