const errorHandling = (err, req, res, next) => {
    console.error("API Error:", err.stack || err);
    const statusCode = err.status || err.statusCode || 500;
    res.status(statusCode).json({
        status: statusCode,
        message: err.message || "Something went wrong",
        data: null,
        error: err.message || String(err),
    });
};


export default errorHandling;
