package com.bluemoon.backend.api;

/** A binary response whose content type was checked by the feature that produced it. */
public record FileDownload(byte[] content, String contentType, String fileName) { }
