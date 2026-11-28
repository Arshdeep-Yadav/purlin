//! Python bindings for `rust/workloads/search_bench.py`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

#![allow(clippy::too_many_arguments)]

use pyo3::prelude::*;

pub mod js;
pub mod port;
pub mod pyconv;
pub mod pynum;

#[allow(unused_imports)]
use pynum::Num;

fn error(message: String) -> PyErr {
    use pyo3::exceptions as e;
    /// `Err("Kind: text")` for a `Kind` the match below does not know: a built-in exception's name or
    /// `package.module.Class`, called with the text. None when it names no `Exception` subclass or the
    /// class cannot be made from the text alone (its constructor takes more arguments).
    fn named_error(kind: &str, text: &str) -> Option<PyErr> {
        Python::attach(|py| {
            // Each dotted part must be a Python identifier, by Python's own rules (`str.isidentifier`).
            let identifier = |part: &str| {
                pyo3::types::PyString::new(py, part)
                    .call_method0("isidentifier")
                    .and_then(|ok| ok.extract::<bool>())
                    .unwrap_or(false)
            };
            if !kind.split('.').all(identifier) {
                return None;
            }
            let (module, name) = kind.rsplit_once('.').unwrap_or(("builtins", kind));
            let class = py.import(module).ok()?.getattr(name).ok()?;
            let class = class.cast_into::<pyo3::types::PyType>().ok()?;
            if !class
                .is_subclass_of::<pyo3::exceptions::PyException>()
                .ok()?
            {
                return None;
            }
            let value = class.call1((text,)).ok()?;
            if !value.is_instance(&class).ok()? {
                return None;
            }
            Some(PyErr::from_value(value))
        })
    }
    let (kind, text) = message.split_once(": ").unwrap_or(("", message.as_str()));
    let text = text.to_string();
    match kind {
        "TypeError" => e::PyTypeError::new_err(text),
        "KeyError" => e::PyKeyError::new_err(text),
        "IndexError" => e::PyIndexError::new_err(text),
        "OverflowError" => e::PyOverflowError::new_err(text),
        "ZeroDivisionError" => e::PyZeroDivisionError::new_err(text),
        "AttributeError" => e::PyAttributeError::new_err(text),
        "RuntimeError" => e::PyRuntimeError::new_err(text),
        "NotImplementedError" => e::PyNotImplementedError::new_err(text),
        "LookupError" => e::PyLookupError::new_err(text),
        "ArithmeticError" => e::PyArithmeticError::new_err(text),
        "UnicodeError" => e::PyUnicodeError::new_err(text),
        "ValueError" => e::PyValueError::new_err(text),
        _ => named_error(kind, &text).unwrap_or_else(|| e::PyValueError::new_err(message)),
    }
}

fn plan_search_inner(query: String, max_subqueries: i64) -> Result<serde_json::Value, String> {
    let out = port::plan_search(query, max_subqueries)?;
    Ok(out)
}

/// `plan_search`.
#[pyfunction]
#[pyo3(name = "plan_search", signature = (query, max_subqueries))]
fn plan_search(py: Python<'_>, query: String, max_subqueries: i64) -> PyResult<Py<PyAny>> {
    plan_search_inner(query, max_subqueries)
        .map_err(error)
        .and_then(|v| crate::pyconv::ToPy::to_py(&v, py))
}

fn rerank_inner(
    query: String,
    hits: Bound<'_, PyAny>,
    top_k: i64,
) -> Result<Vec<serde_json::Value>, String> {
    let hits: Vec<serde_json::Value> = crate::pyconv::FromPy::from_py(&hits)?;
    let out = port::rerank(query, hits, top_k)?;
    Ok(out)
}

/// `rerank`.
#[pyfunction]
#[pyo3(name = "rerank", signature = (query, hits, top_k))]
fn rerank(
    py: Python<'_>,
    query: String,
    hits: Bound<'_, PyAny>,
    top_k: i64,
) -> PyResult<Py<PyAny>> {
    rerank_inner(query, hits, top_k)
        .map_err(error)
        .and_then(|v| crate::pyconv::ToPy::to_py(&v, py))
}

fn validate_citations_inner(
    answer: String,
    sources: Bound<'_, PyAny>,
) -> Result<serde_json::Value, String> {
    let sources: Vec<serde_json::Value> = crate::pyconv::FromPy::from_py(&sources)?;
    let out = port::validate_citations(answer, sources)?;
    Ok(out)
}

/// `validate_citations`.
#[pyfunction]
#[pyo3(name = "validate_citations", signature = (answer, sources))]
fn validate_citations(
    py: Python<'_>,
    answer: String,
    sources: Bound<'_, PyAny>,
) -> PyResult<Py<PyAny>> {
    validate_citations_inner(answer, sources)
        .map_err(error)
        .and_then(|v| crate::pyconv::ToPy::to_py(&v, py))
}

fn source_record_create_inner(
    index: i64,
    title: String,
    url: String,
) -> Result<serde_json::Value, String> {
    let out = port::source_record_create(index, title, url)?;
    Ok(out)
}

/// `source_record_create`.
#[pyfunction]
#[pyo3(name = "source_record_create", signature = (index, title, url))]
fn source_record_create(
    py: Python<'_>,
    index: i64,
    title: String,
    url: String,
) -> PyResult<Py<PyAny>> {
    source_record_create_inner(index, title, url)
        .map_err(error)
        .and_then(|v| crate::pyconv::ToPy::to_py(&v, py))
}

#[pymodule]
#[pyo3(name = "_native")]
fn native_module(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(plan_search, m)?)?;
    m.add_function(wrap_pyfunction!(rerank, m)?)?;
    m.add_function(wrap_pyfunction!(validate_citations, m)?)?;
    m.add_function(wrap_pyfunction!(source_record_create, m)?)?;
    Ok(())
}
