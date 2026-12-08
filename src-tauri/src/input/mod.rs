//! Global input listener. Each platform backend folds events into a shared `Delta`.
//! Backends expose `start(sink) -> Result<Listener, String>` and `Listener::stop(self)`.

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::{permission_granted, request_permission, secure_input, start, watch_input_source, Listener};

#[cfg(any(target_os = "windows", test))]
mod win_hook;

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub use windows::{permission_granted, request_permission, secure_input, start, Listener};

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
compile_error!("Keyduck supports only macOS and Windows");
